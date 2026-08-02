// SEC MVP · M7 푸시 발송 Edge Function (Deno).
// 배포:   supabase functions deploy send-push
// 시크릿: supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:연구자@example.com
// 크론:   Supabase Dashboard → Integrations → Cron → 30분마다 이 함수 호출 (SUPABASE_SETUP.md 참조)
//
// 프라이버시 (마스터 프롬프트 §4.3):
// - 발송 payload에는 {kind}만 담는다. 잠금화면 문구는 클라이언트 SW의 고정 사전에서 나온다.
// - seed_text·notice_text·대화 등 사용자 텍스트는 이 함수가 조회조차 하지 않는다.
// - 발송 기록: session_metrics에 event_type='push_sent'로 종류·시각만 적재 (연구 지표 push_sent_at).

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import { duePushKind, localNow } from "./pushPolicy.ts";

Deno.serve(async (req) => {
  // 크론 호출 보호: service role 키를 아는 호출자(스케줄러)만 실행
  const authHeader = req.headers.get("Authorization") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!authHeader.includes(serviceKey)) {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  }

  webpush.setVapidDetails(
    Deno.env.get("VAPID_SUBJECT") ?? "mailto:researcher@example.com",
    Deno.env.get("VAPID_PUBLIC_KEY")!,
    Deno.env.get("VAPID_PRIVATE_KEY")!
  );

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey);
  const { data: subs, error } = await admin
    .from("push_subscriptions")
    .select("endpoint,p256dh,auth,pseudo_id,morning_time,evening_time,timezone")
    .eq("enabled", true);
  if (error) return new Response(JSON.stringify({ error: "db_error" }), { status: 500 });

  const now = new Date();
  let sent = 0;
  const logs: Array<Record<string, unknown>> = [];

  for (const s of subs ?? []) {
    const { day, hhmm } = localNow(s.timezone ?? "Asia/Seoul", now);
    const kind = duePushKind(day, hhmm, s.morning_time, s.evening_time);
    if (!kind) continue;
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ kind }) // 사용자 텍스트 없음 — kind만
      );
      sent++;
      logs.push({
        client_request_id: crypto.randomUUID(),
        auth_uid: null, // service role 삽입 — 행 소유는 발송 로그이므로 pseudo_id로만 연결
        pseudo_id: s.pseudo_id,
        event_type: "push_sent",
        payload: { pseudoId: s.pseudo_id, kind, sentAt: now.toISOString() }
      });
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) {
        // 만료된 구독 정리
        await admin.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      } else {
        console.error("push_send_status", code ?? "unknown"); // 본문 로그 금지
      }
    }
  }

  if (logs.length > 0) {
    // auth_uid는 not null default auth.uid() — service role에는 uid가 없으므로 명시 조회 후 채움
    for (const l of logs) {
      const { data: sub } = await admin
        .from("push_subscriptions")
        .select("auth_uid")
        .eq("pseudo_id", l.pseudo_id as string)
        .limit(1)
        .maybeSingle();
      l.auth_uid = sub?.auth_uid ?? null;
    }
    await admin.from("session_metrics").insert(logs.filter((l) => l.auth_uid !== null));
  }

  return new Response(JSON.stringify({ ok: true, sent }), {
    headers: { "Content-Type": "application/json" }
  });
});
