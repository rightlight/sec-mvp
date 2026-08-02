import {
  truncateHistory,
  type CoachContext,
  type CoachHistoryMessage,
  type CoachKind
} from "../../../supabase/functions/coach-respond/coachPolicy";
import { supabaseCoachTransport, type CoachTransport } from "./coachTransport";
import {
  weekdayFallback,
  sawbFallback,
  sundayFallback,
  WEEKDAY_MAX_ASSISTANT_RESPONSES,
  SUNDAY_MAX_ASSISTANT_RESPONSES,
  PROMPT_VERSION as FALLBACK_PROMPT_VERSION
} from "./fallbackCoach";

/**
 * M6b 코치 서비스.
 * - AI(Edge Function 경유)를 먼저 시도하고, 실패·미설정 시 승인된 고정 폴백으로 전환한다.
 * - 정책: coach_mode = ai | fallback (실패 시 폴백, 04_AI_COACH_POLICY.md)
 * - 클라이언트 측에서도 응답 상한을 지킨다 (서버 상한과 이중 방어).
 * - StrictMode 이중 마운트·이중 클릭 대비: 동일 키의 진행 중 요청은 같은 Promise를 반환.
 */

export interface CoachServiceReply {
  text: string;
  mode: "ai" | "fallback";
  modelId?: string;
  promptVersion: string;
}

const caps: Record<CoachKind, number> = {
  weekday: WEEKDAY_MAX_ASSISTANT_RESPONSES,
  sawb: WEEKDAY_MAX_ASSISTANT_RESPONSES,
  sunday: SUNDAY_MAX_ASSISTANT_RESPONSES
};

function fallbackFor(kind: CoachKind, index: number): string | null {
  if (kind === "weekday") return weekdayFallback(index);
  if (kind === "sawb") return sawbFallback(index);
  return sundayFallback(index);
}

const inflight = new Map<string, Promise<CoachServiceReply | null>>();

/**
 * n번째(0부터) 코치 응답을 얻는다. 상한 초과 시 null.
 * @param dedupeKey 같은 세션·같은 순번의 중복 요청 방지 키 (예: `${recordId}:${index}`)
 */
export function getCoachReply(opts: {
  kind: CoachKind;
  index: number;
  context: CoachContext;
  history: CoachHistoryMessage[];
  dedupeKey: string;
  transport?: CoachTransport | null;
}): Promise<CoachServiceReply | null> {
  const { kind, index, context, history, dedupeKey } = opts;
  if (index < 0 || index >= caps[kind]) return Promise.resolve(null);

  const existing = inflight.get(dedupeKey);
  if (existing) return existing;

  const transport =
    opts.transport !== undefined ? opts.transport : supabaseCoachTransport();

  const p = (async (): Promise<CoachServiceReply | null> => {
    if (transport) {
      try {
        const reply = await transport.requestReply(kind, context, truncateHistory(history));
        if (reply) {
          return {
            text: reply.text,
            mode: "ai",
            modelId: reply.modelId,
            promptVersion: reply.promptVersion
          };
        }
      } catch {
        // 원문·오류 본문을 어디에도 기록하지 않고 폴백으로 전환
      }
    }
    const text = fallbackFor(kind, index);
    if (!text) return null;
    return { text, mode: "fallback", promptVersion: FALLBACK_PROMPT_VERSION };
  })().finally(() => {
    inflight.delete(dedupeKey);
  });

  inflight.set(dedupeKey, p);
  return p;
}
