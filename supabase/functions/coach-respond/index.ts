// SEC MVP · M6b 코치 중계 Edge Function (Deno).
// 배포: supabase functions deploy coach-respond
// 시크릿: supabase secrets set ANTHROPIC_API_KEY=... ANTHROPIC_MODEL_ID=claude-sonnet-4-6
//
// 원칙 (04_AI_COACH_POLICY.md §3.3):
// - API 키는 서버에만 존재. 클라이언트는 Supabase 익명 세션(JWT)으로 이 함수만 호출.
// - Anthropic에는 pseudoId·학교명·연락처·기기정보를 보내지 않는다 (요청 자체에 없음).
// - 요청·응답 원문을 로그에 남기지 않는다 (이 파일에 본문 console.log 없음 — 유지할 것).
// - 상한은 서버에서 강제: 세션 종류별 일일 상한 + 참여자 전체 100회 (coach_usage 테이블).

import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  buildSystemPrompt,
  isCoachKind,
  limitDecision,
  truncateHistory,
  COACH_PROMPT_VERSION,
  type CoachContext,
  type CoachHistoryMessage
} from "./coachPolicy.ts";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type"
    }
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return json(200, { ok: true });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  // 호출자 확인 (익명 인증 JWT) — 상한 집계 키로만 사용, Anthropic에는 전달하지 않음
  const authHeader = req.headers.get("Authorization") ?? "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } }
  });
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) return json(401, { error: "unauthorized" });
  const uid = userData.user.id;

  // 요청 파싱 (원문은 로그 금지)
  let body: {
    kind?: unknown;
    context?: CoachContext;
    messages?: CoachHistoryMessage[];
  };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "bad_request" });
  }
  if (!isCoachKind(body.kind)) return json(400, { error: "bad_kind" });
  const kind = body.kind;
  const context: CoachContext = body.context ?? {};
  const history = truncateHistory(
    (body.messages ?? []).filter(
      (m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string"
    )
  );

  // 서버 측 상한 (service role — 클라이언트는 이 테이블에 접근 불가)
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey);
  const today = new Date().toISOString().slice(0, 10);

  const { data: todayRow } = await admin
    .from("coach_usage")
    .select("response_count")
    .eq("auth_uid", uid)
    .eq("used_on", today)
    .eq("session_kind", kind)
    .maybeSingle();
  const { data: totalRows } = await admin
    .from("coach_usage")
    .select("response_count")
    .eq("auth_uid", uid);
  const todayCount = todayRow?.response_count ?? 0;
  const totalCount = (totalRows ?? []).reduce(
    (s: number, r: { response_count: number }) => s + r.response_count,
    0
  );
  const decision = limitDecision(kind, todayCount, totalCount);
  if (decision !== "ok") return json(429, { error: decision });

  // Anthropic 호출 — 시스템 프롬프트는 당일 최소 컨텍스트만 포함
  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json(503, { error: "not_configured" });
  const modelId = Deno.env.get("ANTHROPIC_MODEL_ID") ?? "claude-sonnet-4-6";

  const messages =
    history.length > 0
      ? history
      : [{ role: "user" as const, content: "오늘의 세션 입력을 바탕으로 첫 성찰 대화를 시작해 주세요." }];

  const res = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: modelId,
      max_tokens: 1000,
      system: buildSystemPrompt(kind, context),
      messages
    })
  });
  if (!res.ok) {
    // 상태 코드만 로그 (본문 로그 금지)
    console.error("anthropic_status", res.status);
    return json(502, { error: "upstream_error" });
  }
  const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
  const text = (data.content ?? [])
    .map((b) => (b.type === "text" ? (b.text ?? "") : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
  if (!text) return json(502, { error: "empty_response" });

  // 사용량 증가 (응답 성공 시에만)
  await admin.from("coach_usage").upsert(
    {
      auth_uid: uid,
      used_on: today,
      session_kind: kind,
      response_count: todayCount + 1
    },
    { onConflict: "auth_uid,used_on,session_kind" }
  );

  return json(200, { text, modelId, promptVersion: COACH_PROMPT_VERSION });
});
