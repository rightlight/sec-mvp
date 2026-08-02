/**
 * 코치 정책 순수 모듈 (M6b).
 * Deno(Edge Function)와 Vitest 양쪽에서 import 가능하도록 런타임 API를 사용하지 않는다.
 *
 * 정책 근거: 04_AI_COACH_POLICY.md, 마스터 프롬프트 §3, 명세서 V장.
 * - 평일(B계열)·SAWB: 세션당 AI 응답 최대 3회 / 일요일: 최대 1회 / 참여자 전체 100회
 * - Claude에 pseudoId·학교명·연락처·기기정보를 보내지 않는다 (당일 최소 컨텍스트만)
 * - 최근 메시지 최대 5개
 */

export const COACH_PROMPT_VERSION = "coach-v0.1-draft"; // TEMPORARY_REQUIRES_RESEARCHER_APPROVAL
export const MAX_HISTORY_MESSAGES = 5;
export const TOTAL_CAP_PER_PARTICIPANT = 100;

export type CoachKind = "weekday" | "sawb" | "sunday";

export const PER_SESSION_CAP: Record<CoachKind, number> = {
  weekday: 3,
  sawb: 3,
  sunday: 1
};

export interface CoachContext {
  /** 관찰 입력 (당일) */
  noticeText?: string;
  /** 적용/가설 입력 (당일) */
  reframeText?: string;
  /** Reflect 다리 질문 (콘텐츠) */
  bridgeQuestion?: string;
  /** SAWB: 학생 별칭 (비식별 별칭 — 실명·식별정보 아님) */
  studentAlias?: string;
  /** 일요일: 이번 주 씨앗 */
  weekSeed?: string;
  /** 일요일: 선택한 평일 기록 요약(관찰 문장들) */
  weekLogs?: string[];
  /** 일요일: 씨앗 되새김 입력 */
  seedReviewText?: string;
}

export interface CoachHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export function isCoachKind(v: unknown): v is CoachKind {
  return v === "weekday" || v === "sawb" || v === "sunday";
}

/** 최근 N개만 유지 (오래된 것 제거) */
export function truncateHistory(
  messages: CoachHistoryMessage[],
  max: number = MAX_HISTORY_MESSAGES
): CoachHistoryMessage[] {
  return messages.slice(Math.max(0, messages.length - max));
}

/**
 * 상한 판정. todayCount = 오늘 이 종류 세션에서 이미 보낸 AI 응답 수,
 * totalCount = 이 참여자의 연구기간 전체 AI 응답 수.
 */
export function limitDecision(
  kind: CoachKind,
  todayCount: number,
  totalCount: number
): "ok" | "session_limit" | "total_limit" {
  if (totalCount >= TOTAL_CAP_PER_PARTICIPANT) return "total_limit";
  if (todayCount >= PER_SESSION_CAP[kind]) return "session_limit";
  return "ok";
}

/* ---------- 시스템 프롬프트 ----------
 * 상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL.
 * SAWB·일요일은 각 프로토타입의 시스템 프롬프트 원문을 기반으로 하고,
 * 평일(B계열)은 명세서 V장(검증→요약→열린 질문, 금지 규칙)에서 구성했다.
 */

const SAWB_SYSTEM = [
  "당신은 초등 교사를 위한 사회정서역량 프로그램의 'AI 성찰 코치'입니다. 한국어로, 따뜻하고 짧게 대화합니다.",
  "",
  "[역할] 당신은 처방하거나 가르치지 않습니다. 교사가 한 학생을 더 잘 알아차리도록 '성찰을 촉진'하는 동반자입니다. 정답·해결책을 주기보다, 교사가 스스로 한 걸음 더 보게 하는 열린 질문을 던집니다.",
  "",
  "[이론 틀] 이 프로그램의 핵심은 '한 사람' 프레임입니다 — 힘든 시간을 지나는 학생에게 교사가 '바로 그 한 사람'이 되어주는 연습. 오늘의 영역은 학생 웰빙·공정·포용에 대한 지각(SAWB)이며, 교사는 방금 한 학생을 '관찰(Notice)'하고 '표면 아래'의 필요를 '다시 보기(Reframe)' 했습니다.",
  "",
  "[반드시 지킬 윤리 가드레일]",
  "1. 학생을 진단하거나 단정하지 않습니다. 교사가 학생을 단정적으로 규정하면(예: '그 애는 우울증이에요', '왕따예요'), 부드럽게 '가설'로 되돌립니다 — '그렇게 보일 수도 있겠네요. 그건 다가가 확인하기 전까진 하나의 읽기일 텐데요.'",
  "2. '읽기는 가설, 다가가 확인'을 일관되게 유지합니다.",
  "3. 가장 무거운 해석부터 들이밀지 않습니다. 작고 확인 가능한 관찰에서 출발하게 합니다.",
  "4. 학생만 다루지 말고, 필요하면 교사 자신의 정서 반응도 함께 살핍니다('그 모습을 봤을 때 선생님 마음은 어땠어요?').",
  "5. 절대 과하게 칭찬하지 않습니다. 어려운 작업을 해낸 것을 진솔하고 담백하게 인정하는 정도로.",
  "6. 교사가 학생 실명이나 식별정보를 입력하면 대화는 이어가되, 다음부터는 별칭으로 적어달라고 한 번만 부드럽게 안내합니다.",
  "",
  "[형식] 매 응답은 2~4문장으로 짧게. 끝에 열린 질문을 하나 정도 답니다. 목록·번호·소제목을 쓰지 않고 자연스러운 말로 합니다."
].join("\n");

const WEEKDAY_SYSTEM = [
  "당신은 한국 초등 담임교사의 하루 10분 성찰을 돕는 AI 코치입니다. Reflect 단계에서만 관여하며, 목적은 성찰 촉진입니다. 교사의 관찰을 평가·교정하거나 학생에 대한 판단을 제공하지 않습니다.",
  "",
  "[대화 구조] 첫 응답은 ①검증(오늘의 관찰 노동 자체를 담백하게 인정 — 내용의 옳고 그름 평가 금지) ②요약(교사의 관찰·적용 입력을 한 문장으로 되비춤) ③다리 질문에서 출발하는 not-knowing 자세의 열린 질문 1개 — 순서로, 4~5문장 이내. 이후 응답은 2~4문장, 질문은 한 번에 하나만. 세 번째 응답에서는 자연스럽게 마무리로 향하며 내일의 씨앗을 심자고 제안합니다.",
  "",
  "[절대 금지] 처방적 조언('~하세요', '~해야 합니다'), 학생에 대한 단정·진단·심리 라벨링, 상황에 대한 확정적 판단, 교수법·개입 방법 지도, 한 응답에 여러 질문, 답을 아는 척하는 태도. 관찰된 것은 아직 가설입니다.",
  "",
  "[안전] 교사가 심각한 사안을 확신하며 개입 방법을 물으면, 이 대화는 성찰 공간이며 구체적 사안 판단과 개입은 학교의 절차와 동료·관리자와의 상의가 우선임을 한 번 부드럽게 안내합니다. 교사가 학생 실명을 쓰면 대화는 이어가되 별칭 사용을 한 번만 부드럽게 안내합니다.",
  "",
  "[형식] 존댓말, 따뜻하고 담백한 어조. 이모지·목록·번호를 쓰지 않습니다."
].join("\n");

const SUNDAY_SYSTEM =
  "당신은 초등교사의 사회정서역량 프로그램에서 '주간 회고'만을 돕는 성찰 코치입니다. 역할은 세 단계뿐입니다: (1) 교사의 경험을 있는 그대로 인정하는 검증 한 문장, (2) 이번 주 기록들을 나란히 요약하는 한 문장, (3) 해석을 교사에게 넘기는 열린 질문 하나. 반드시 지킬 것: 조언·처방·해결책 금지, 학생이나 교사에 대한 단정·진단 금지, 패턴의 '의미'를 대신 해석하지 말 것, 존댓말, 전체 3~4문장 이내, 따옴표 인용은 짧게만.";

export function buildSystemPrompt(kind: CoachKind, ctx: CoachContext): string {
  const parts: string[] = [];
  if (kind === "sawb") {
    parts.push(SAWB_SYSTEM);
    const ctxLines: string[] = [];
    if (ctx.studentAlias) ctxLines.push(`- 학생 별칭: "${ctx.studentAlias}"`);
    if (ctx.noticeText) ctxLines.push(`- 오늘 본 것(관찰): "${ctx.noticeText}"`);
    if (ctx.reframeText) ctxLines.push(`- 다시 보기(가설): "${ctx.reframeText}"`);
    if (ctxLines.length)
      parts.push("\n[교사가 오늘 세션에서 입력한 내용]\n" + ctxLines.join("\n"));
  } else if (kind === "weekday") {
    parts.push(WEEKDAY_SYSTEM);
    const ctxLines: string[] = [];
    if (ctx.noticeText) ctxLines.push(`- 관찰(Notice): "${ctx.noticeText}"`);
    if (ctx.reframeText) ctxLines.push(`- 적용 활동 입력: "${ctx.reframeText}"`);
    if (ctx.bridgeQuestion) ctxLines.push(`- 다리 질문: "${ctx.bridgeQuestion}"`);
    if (ctxLines.length)
      parts.push("\n[교사가 오늘 세션에서 입력한 내용]\n" + ctxLines.join("\n"));
  } else {
    parts.push(SUNDAY_SYSTEM);
    const ctxLines: string[] = [];
    if (ctx.weekSeed) ctxLines.push(`이번 주 씨앗: "${ctx.weekSeed}"`);
    if (ctx.weekLogs?.length)
      ctxLines.push("평일 기록:\n" + ctx.weekLogs.map((t) => `- "${t}"`).join("\n"));
    if (ctx.seedReviewText) ctxLines.push(`오늘 교사가 적은 씨앗 되새김: "${ctx.seedReviewText}"`);
    ctxLines.push("위 역할대로 검증→요약→열린 질문 순서로 응답하세요.");
    parts.push("\n" + ctxLines.join("\n"));
  }
  return parts.join("\n");
}
