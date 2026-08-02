import { getSupabase } from "../../services/supabaseClient";
import type {
  CoachContext,
  CoachHistoryMessage,
  CoachKind
} from "../../../supabase/functions/coach-respond/coachPolicy";

/**
 * M6b 코치 전송부.
 * - 클라이언트는 Anthropic을 직접 호출하지 않는다. Edge Function(coach-respond)만 호출.
 * - env 미설정(로컬 전용 모드)이면 null → 화면은 지금까지처럼 고정 폴백만 사용.
 * - 요청에 pseudoId·학교명·연락처·기기정보를 넣지 않는다 (당일 최소 컨텍스트만).
 */

export interface CoachReply {
  text: string;
  modelId: string;
  promptVersion: string;
}

export interface CoachTransport {
  requestReply(
    kind: CoachKind,
    context: CoachContext,
    messages: CoachHistoryMessage[]
  ): Promise<CoachReply | null>;
}

export function supabaseCoachTransport(): CoachTransport | null {
  const sb = getSupabase();
  if (!sb) return null;
  return {
    async requestReply(kind, context, messages) {
      // 익명 세션 보장 (지표 전송과 동일 계정 → 서버 상한이 참여자 단위로 집계됨)
      const { data } = await sb.auth.getSession();
      if (!data.session) {
        const { error } = await sb.auth.signInAnonymously();
        if (error) return null;
      }
      const { data: res, error } = await sb.functions.invoke("coach-respond", {
        body: { kind, context, messages }
      });
      if (error || !res || typeof res.text !== "string" || !res.text) return null;
      return {
        text: res.text,
        modelId: typeof res.modelId === "string" ? res.modelId : "unknown",
        promptVersion:
          typeof res.promptVersion === "string" ? res.promptVersion : "unknown"
      };
    }
  };
}
