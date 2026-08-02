import { db } from "../db/database";
import { enqueueSessionAbandoned } from "./metrics";

/**
 * 중도 이탈 보고 (2026-08-01 채택분).
 * 앱을 열 때, "오늘 이전 날짜"의 미완료 세션·주간 기록을 찾아
 * 마지막 단계명만 1회 보고한다 (자유서술 없음, abandonReported 플래그로 중복 방지).
 * 오늘의 미완료 세션은 아직 이어서 할 수 있으므로 보고하지 않는다.
 */
export async function reportAbandonedSessions(): Promise<number> {
  const todayStr = new Date().toISOString().slice(0, 10);
  let reported = 0;

  const sessions = await db.sessionRecords
    .filter(
      (r) =>
        r.completedAt === null &&
        r.sessionDate < todayStr &&
        r.abandonReported !== true &&
        r.currentStep !== "home" // 시작 전 빈 레코드는 이탈로 치지 않음
    )
    .toArray();
  for (const r of sessions) {
    await enqueueSessionAbandoned({
      sessionId: r.sessionId,
      sessionDate: r.sessionDate,
      abandonedStep: r.currentStep
    });
    await db.sessionRecords.update(r.id, { abandonReported: true });
    reported++;
  }

  const weeklies = await db.weeklyRecords
    .filter(
      (r) =>
        r.completedAt === null &&
        r.startedAt.slice(0, 10) < todayStr &&
        r.abandonReported !== true &&
        r.currentStep !== "intro"
    )
    .toArray();
  for (const r of weeklies) {
    await enqueueSessionAbandoned({
      sessionId: r.sessionId,
      sessionDate: r.startedAt.slice(0, 10),
      abandonedStep: r.currentStep
    });
    await db.weeklyRecords.update(r.id, { abandonReported: true });
    reported++;
  }
  return reported;
}
