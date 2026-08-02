import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";
import { recordConsent } from "../src/services/profile";
import { assertOutboxPayload } from "../src/research/outboxSchemas";
import {
  startStepTimer,
  advanceStepTimer,
  stepSeconds,
  timeBandOf,
  bucketOf
} from "../src/research/extendedMetrics";
import { reportAbandonedSessions } from "../src/research/abandonment";
import { createSessionRecord, updateSessionRecord } from "../src/db/repositories/sessionRepo";
import { SawbSession } from "../src/screens/sawb/SawbSession";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("확장 지표 — 순수 함수", () => {
  it("단계 버킷 매핑: apply는 reframe으로, home·seed·done은 제외", () => {
    expect(bucketOf("apply")).toBe("reframe");
    expect(bucketOf("attune")).toBe("attune");
    expect(bucketOf("home")).toBeNull();
    expect(bucketOf("seed")).toBeNull();
  });

  it("단계 체류시간 누적", () => {
    const t = startStepTimer("attune", 0);
    advanceStepTimer(t, "notice", 30_000);
    advanceStepTimer(t, "reframe", 90_000);
    advanceStepTimer(t, "coach", 150_000);
    advanceStepTimer(t, "done", 210_000);
    expect(stepSeconds(t)).toEqual({
      attuneSeconds: 30,
      noticeSeconds: 60,
      reframeSeconds: 60,
      coachSeconds: 60
    });
  });

  it("시각대 4구간", () => {
    expect(timeBandOf(new Date("2026-09-01T07:30:00"))).toBe("morning");
    expect(timeBandOf(new Date("2026-09-01T13:00:00"))).toBe("day");
    expect(timeBandOf(new Date("2026-09-01T20:00:00"))).toBe("evening");
    expect(timeBandOf(new Date("2026-09-01T23:30:00"))).toBe("night");
  });
});

describe("확장 지표 — 봉인 스키마", () => {
  it("session_rating: 1~5 숫자만, 범위 밖·자유 문자열 거부", () => {
    const base = {
      pseudoId: "p1",
      sessionId: "B1",
      sessionDate: "2026-09-01",
      ratingVersion: "rating-v0.1-draft"
    };
    expect(() => assertOutboxPayload("session_rating", { ...base, rating: 4 })).not.toThrow();
    expect(() =>
      assertOutboxPayload("session_rating", { ...base, weeklyItems: [3, 5, 1] })
    ).not.toThrow();
    expect(() => assertOutboxPayload("session_rating", { ...base, rating: 6 })).toThrow();
    expect(() =>
      assertOutboxPayload("session_rating", { ...base, rating: 4, comment: "자유 의견" })
    ).toThrow();
  });

  it("session_metric 확장 필드 허용 + abandonedStep은 토큰만", () => {
    expect(() =>
      assertOutboxPayload("session_metric", {
        pseudoId: "p1",
        sessionId: "SAWB1",
        sessionDate: "2026-09-01",
        contentVersion: "sawb-prototype-v1",
        schemaVersion: "local-v1",
        started: true,
        completed: true,
        safetyNetUsed: false,
        safetyNetModalShown: false,
        attuneSeconds: 40,
        noticeSeconds: 120,
        noticeLength: 85,
        startTimeBand: "evening"
      })
    ).not.toThrow();
    expect(() =>
      assertOutboxPayload("session_abandoned", {
        pseudoId: "p1",
        sessionId: "B1",
        sessionDate: "2026-09-01",
        abandonedStep: "notice"
      })
    ).not.toThrow();
    expect(() =>
      assertOutboxPayload("session_abandoned", {
        pseudoId: "p1",
        sessionId: "B1",
        sessionDate: "2026-09-01",
        abandonedStep: "관찰 중에 그만둠" // 자유 문장 불가
      })
    ).toThrow();
  });
});

describe("중도 이탈 보고", () => {
  it("어제의 미완료 세션만 1회 보고, 오늘 것과 빈 레코드는 제외", async () => {
    await recordConsent("consent-v0.3");
    const stale = await createSessionRecord("B1", "v1");
    await updateSessionRecord(stale.id, { currentStep: "notice" });
    await db.sessionRecords.update(stale.id, { sessionDate: "2020-01-01" });
    const todayRow = await createSessionRecord("SAWB1", "v1");
    await updateSessionRecord(todayRow.id, { currentStep: "notice" }); // 오늘 → 제외
    const blank = await createSessionRecord("B1", "v1"); // home 상태 → 제외
    await db.sessionRecords.update(blank.id, { sessionDate: "2020-01-02" });

    expect(await reportAbandonedSessions()).toBe(1);
    const rows = await db.outbox.filter((r) => r.eventType === "session_abandoned").toArray();
    expect(rows.length).toBe(1);
    expect(rows[0].payload.abandonedStep).toBe("notice");
    expect(rows[0].payload.sessionDate).toBe("2020-01-01");
    // 두 번째 호출은 중복 보고하지 않는다
    expect(await reportAbandonedSessions()).toBe(0);
  });
});

describe("세션 직후 평가 위젯 (SAWB)", () => {
  it("완료 화면에서 4를 탭하면 봉인된 session_rating이 적재되고, 지표에는 확장 필드가 담긴다", async () => {
    await recordConsent("consent-v0.3");
    const user = userEvent.setup();
    render(<SawbSession onExit={() => {}} />);
    await user.type(await screen.findByLabelText(/그 학생을 부를 별칭/), "그늘");
    await user.click(screen.getByRole("button", { name: "시작하기" }));
    await user.click(screen.getByRole("button", { name: "준비됐어요" }));
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "복도 끝에 혼자 서 있었다");
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.type(screen.getByLabelText(/이 렌즈로 다시 본다면/), "타이밍 문제일 수도");
    await user.click(screen.getByRole("button", { name: "코치와 이야기하기" }));
    await screen.findByText(/쉽지 않은 일입니다/);
    await user.click(screen.getByRole("button", { name: "세션 마치기" }));
    await screen.findByText(/오늘도 지켰어요/);

    await user.click(screen.getByRole("button", { name: "4" }));
    expect(await screen.findByText("고맙습니다.")).toBeInTheDocument();

    await waitFor(async () => {
      const ratings = await db.outbox.filter((r) => r.eventType === "session_rating").toArray();
      expect(ratings.length).toBe(1);
      expect(ratings[0].payload.rating).toBe(4);
      const metric = await db.outbox.filter((r) => r.eventType === "session_metric").toArray();
      expect(metric[0].payload.noticeLength).toBeGreaterThan(0);
      expect(metric[0].payload.startTimeBand).toBeDefined();
      expect(metric[0].payload.noticeSeconds).toBeDefined();
      // 여전히 자유서술 원문은 없다
      expect(JSON.stringify([...ratings, ...metric])).not.toContain("복도 끝");
    });
  });
});
