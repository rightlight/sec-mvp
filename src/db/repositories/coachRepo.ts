import { db, type CoachMessageRow } from "../database";
import { encryptText, decryptText } from "../../services/crypto";

/**
 * AI 대화 전문은 로컬에만 저장한다. 서버 전송 금지.
 * M4: 대화 본문(text)은 AES-GCM으로 암호화되어 저장된다.
 */

export async function addCoachMessage(
  sessionId: string,
  role: "assistant" | "user",
  text: string,
  stage: string,
  meta?: { mode?: "ai" | "fallback"; modelId?: string }
): Promise<void> {
  await db.coachMessages.add({
    sessionId,
    role,
    text: await encryptText(text),
    stage,
    ...(meta?.mode ? { mode: meta.mode } : {}),
    ...(meta?.modelId ? { modelId: meta.modelId } : {}),
    createdAt: new Date().toISOString()
  });
}

/**
 * 해당 세션에 코치 메시지가 하나도 없을 때만 첫 assistant 메시지를 저장한다.
 * 트랜잭션으로 직렬화해 이중 마운트·이중 클릭에도 중복 저장되지 않는다(멱등).
 * @returns 실제로 저장했으면 true
 */
export async function seedAssistantIfEmpty(
  sessionId: string,
  text: string,
  stage: string,
  meta?: { mode?: "ai" | "fallback"; modelId?: string }
): Promise<boolean> {
  const encrypted = await encryptText(text);
  return db.transaction("rw", db.coachMessages, async () => {
    const count = await db.coachMessages.where({ sessionId }).count();
    if (count > 0) return false;
    await db.coachMessages.add({
      sessionId,
      role: "assistant",
      text: encrypted,
      stage,
      ...(meta?.mode ? { mode: meta.mode } : {}),
      ...(meta?.modelId ? { modelId: meta.modelId } : {}),
      createdAt: new Date().toISOString()
    });
    return true;
  });
}

export async function coachMessagesFor(sessionId: string): Promise<CoachMessageRow[]> {
  const rows = await db.coachMessages.where({ sessionId }).toArray();
  rows.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  return Promise.all(
    rows.map(async (r) => ({ ...r, text: await decryptText(r.text) }))
  );
}

/**
 * 지표용 coach_mode 산정 (M6b): assistant 응답이 없으면 skipped,
 * 하나라도 폴백이면 fallback, 전부 AI면 ai. modelId는 마지막 AI 응답 기준.
 */
export async function coachModeSummary(sessionId: string): Promise<{
  coachMode: "ai" | "fallback" | "skipped";
  coachTurnCount: number;
  modelId?: string;
}> {
  const rows = await db.coachMessages.where({ sessionId }).toArray();
  const assistants = rows.filter((r) => r.role === "assistant");
  if (assistants.length === 0) return { coachMode: "skipped", coachTurnCount: 0 };
  const anyFallback = assistants.some((r) => r.mode !== "ai");
  const lastAi = [...assistants].reverse().find((r) => r.mode === "ai");
  return {
    coachMode: anyFallback ? "fallback" : "ai",
    coachTurnCount: assistants.length,
    modelId: lastAi?.modelId
  };
}
