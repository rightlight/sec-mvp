import { describe, it, expect, beforeEach } from "vitest";
import { db } from "../src/db/database";
import {
  createSessionRecord,
  latestSessionRecord,
  updateSessionRecord,
  completeSessionRecord,
  completedWeekdayRecords
} from "../src/db/repositories/sessionRepo";
import {
  createWeeklyRecord,
  latestWeeklyRecord,
  updateWeeklyRecord,
  completeWeeklyRecord,
  isoWeekId
} from "../src/db/repositories/weeklyRepo";
import { addCoachMessage, coachMessagesFor } from "../src/db/repositories/coachRepo";
import { wipeAllLocalData } from "../src/services/wipe";

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("Dexie 저장·복원", () => {
  it("세션 기록을 저장하고 최신 기록을 복원한다", async () => {
    const row = await createSessionRecord("B1", "b1-prototype-v1");
    await updateSessionRecord(row.id, {
      currentStep: "notice",
      noticeText: "창밖을 봤다",
      attuneStatus: "skipped"
    });
    const latest = await latestSessionRecord("B1");
    expect(latest?.id).toBe(row.id);
    expect(latest?.currentStep).toBe("notice");
    expect(latest?.noticeText).toBe("창밖을 봤다");
    expect(latest?.attuneStatus).toBe("skipped");
    expect(latest?.completedAt).toBeNull();
  });

  it("안전망 노출·사용을 기록한다", async () => {
    const row = await createSessionRecord("B1", "v");
    await updateSessionRecord(row.id, { safetyNetModalShown: true });
    await updateSessionRecord(row.id, { safetyNetUsed: true });
    const latest = await latestSessionRecord("B1");
    expect(latest?.safetyNetModalShown).toBe(true);
    expect(latest?.safetyNetUsed).toBe(true);
  });

  it("완료 정의는 seedText 저장 시점이다", async () => {
    const row = await createSessionRecord("B1", "v");
    await completeSessionRecord(row.id, "교실 문 앞 첫 시선");
    const latest = await latestSessionRecord("B1");
    expect(latest?.seedText).toBe("교실 문 앞 첫 시선");
    expect(latest?.completedAt).not.toBeNull();
    expect(latest?.currentStep).toBe("done");
  });

  it("완료된 평일 기록만 최신순으로 반환한다 (일요일 연결)", async () => {
    const a = await createSessionRecord("B1", "v");
    await new Promise((r) => setTimeout(r, 5));
    const b = await createSessionRecord("B1", "v");
    await updateSessionRecord(b.id, { noticeText: "미완료" });
    await completeSessionRecord(a.id, "씨앗A");
    const done = await completedWeekdayRecords();
    expect(done.map((r) => r.id)).toEqual([a.id]);
  });

  it("코치 대화 전문을 로컬에 저장·복원한다", async () => {
    const row = await createSessionRecord("B1", "v");
    await addCoachMessage(row.id, "assistant", "첫 질문", "reflect");
    await addCoachMessage(row.id, "user", "답변", "reflect");
    const msgs = await coachMessagesFor(row.id);
    expect(msgs.map((m) => m.role)).toEqual(["assistant", "user"]);
  });

  it("주간 기록: 완료 정의는 nextWeekSeedText 저장 시점", async () => {
    const row = await createWeeklyRecord("Sunday1");
    await updateWeeklyRecord(row.id, {
      mediaStatus: "skipped",
      selectedSessionIds: ["x"],
      seedReviewText: "되새김",
      sourceSeedText: "이번 주 씨앗"
    });
    await completeWeeklyRecord(row.id, "다음 주 씨앗");
    const latest = await latestWeeklyRecord("Sunday1");
    expect(latest?.nextWeekSeedText).toBe("다음 주 씨앗");
    expect(latest?.mediaStatus).toBe("skipped");
    expect(latest?.completedAt).not.toBeNull();
  });

  it("isoWeekId 형식", () => {
    expect(isoWeekId(new Date("2026-07-15"))).toMatch(/^\d{4}-W\d{2}$/);
  });
});

describe("전체 삭제", () => {
  it("삭제 후 어떤 기록도 복원되지 않는다", async () => {
    const row = await createSessionRecord("B1", "v");
    await completeSessionRecord(row.id, "씨앗");
    await addCoachMessage(row.id, "assistant", "질문", "reflect");
    await wipeAllLocalData();
    await db.open(); // 새로고침 시뮬레이션
    expect(await latestSessionRecord("B1")).toBeUndefined();
    expect(await completedWeekdayRecords()).toEqual([]);
    expect(await db.coachMessages.count()).toBe(0);
  });
});
