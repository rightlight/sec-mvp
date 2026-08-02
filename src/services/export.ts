import { db } from "../db/database";
import { getProfile } from "./profile";
import { completedWeekdayRecords, latestSessionRecord } from "../db/repositories/sessionRepo";
import { latestWeeklyRecord } from "../db/repositories/weeklyRepo";
import { coachMessagesFor } from "../db/repositories/coachRepo";

/**
 * 데이터 내보내기 (파일럿 수동 수집 경로).
 *
 * 1) 연구 제출용(research): 가명 ID + 구조화 지표만. 자유서술 원문을 절대 포함하지 않는다.
 *    → 참여자가 파일을 연구자에게 전달한다. (자동 서버 전송은 M5 Firebase에서)
 * 2) 본인 보관용(personal): 복호화된 전체 기록. 참여자 열람권 보장용.
 *    연구자에게 제출하는 파일이 아니다 — 파일명과 안내문에 명시한다.
 */

type StructuredSessionSummary = {
  recordId: string;
  sessionId: string;
  sessionDate: string;
  contentVersion: string;
  schemaVersion: string;
  currentStep: string;
  attuneStatus: string | null;
  safetyNetUsed: boolean;
  safetyNetModalShown: boolean;
  startedAt: string;
  completedAt: string | null;
};

export async function buildResearchExport(): Promise<Record<string, unknown>> {
  const profile = await getProfile();
  const sessions = await db.sessionRecords.toArray();
  const weeklies = await db.weeklyRecords.toArray();
  const outbox = await db.outbox.toArray();
  const coachCounts = new Map<string, { assistant: number; user: number }>();
  for (const m of await db.coachMessages.toArray()) {
    const c = coachCounts.get(m.sessionId) ?? { assistant: 0, user: 0 };
    c[m.role] += 1;
    coachCounts.set(m.sessionId, c);
  }
  // 원문 필드는 의도적으로 제외한다 (noticeText/seedText/회고/대화 본문 없음)
  const sessionSummaries: StructuredSessionSummary[] = sessions.map((r) => ({
    recordId: r.id,
    sessionId: r.sessionId,
    sessionDate: r.sessionDate,
    contentVersion: r.contentVersion,
    schemaVersion: r.schemaVersion,
    currentStep: r.currentStep,
    attuneStatus: r.attuneStatus,
    safetyNetUsed: r.safetyNetUsed,
    safetyNetModalShown: r.safetyNetModalShown,
    startedAt: r.startedAt,
    completedAt: r.completedAt
  }));
  const weeklySummaries = weeklies.map((r) => ({
    recordId: r.id,
    weekId: r.weekId,
    sessionId: r.sessionId,
    currentStep: r.currentStep,
    selectedCount: r.selectedSessionIds.length,
    mediaStatus: r.mediaStatus,
    mediaProgressRatio: r.mediaProgressRatio,
    startedAt: r.startedAt,
    completedAt: r.completedAt
  }));
  return {
    exportType: "research_metrics",
    note: "자유서술 원문을 포함하지 않는 연구 제출용 파일입니다.",
    pseudoId: profile?.pseudoId ?? null,
    consentVersion: profile?.consentVersion ?? null,
    consentedAt: profile?.consentedAt ?? null,
    timezone: profile?.timezone ?? null,
    exportedAt: new Date().toISOString(),
    sessionSummaries,
    weeklySummaries,
    coachCounts: Object.fromEntries(coachCounts),
    outbox: outbox.map((o) => ({
      eventType: o.eventType,
      clientRequestId: o.clientRequestId,
      createdAt: o.createdAt,
      payload: o.payload
    }))
  };
}

export async function buildPersonalExport(): Promise<Record<string, unknown>> {
  const profile = await getProfile();
  const [b1, sunday] = [await latestSessionRecord("B1"), await latestWeeklyRecord("Sunday1")];
  const completed = await completedWeekdayRecords();
  const ids = new Set<string>([
    ...completed.map((r) => r.id),
    ...(b1 ? [b1.id] : []),
    ...(sunday ? [sunday.id] : [])
  ]);
  const coach: Record<string, unknown[]> = {};
  for (const id of ids) {
    const msgs = await coachMessagesFor(id);
    if (msgs.length)
      coach[id] = msgs.map((m) => ({ role: m.role, text: m.text, createdAt: m.createdAt }));
  }
  return {
    exportType: "personal_full_copy",
    note: "본인 보관용 전체 기록(복호화)입니다. 연구자 제출용이 아닙니다.",
    pseudoId: profile?.pseudoId ?? null,
    exportedAt: new Date().toISOString(),
    latestWeekday: b1 ?? null,
    latestWeekly: sunday ?? null,
    completedWeekdayRecords: completed,
    coachConversations: coach
  };
}

/** 브라우저에서 JSON 파일 다운로드 */
export function downloadJson(data: Record<string, unknown>, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: "application/json"
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
