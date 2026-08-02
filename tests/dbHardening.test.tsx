import { describe, it, expect, beforeEach } from "vitest";
import { StrictMode } from "react";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { db } from "../src/db/database";
import { B1Session } from "../src/screens/b1/B1Session";
import { SundaySession } from "../src/screens/sunday/SundaySession";
import {
  createSessionRecord,
  getOrCreateLatestSession,
  updateSessionRecord
} from "../src/db/repositories/sessionRepo";
import { getOrCreateLatestWeekly } from "../src/db/repositories/weeklyRepo";
import { seedAssistantIfEmpty } from "../src/db/repositories/coachRepo";
import { resetCryptoCache } from "../src/services/crypto";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
  resetCryptoCache();
});

describe("DB 강건성 (이중 마운트·경합·중복)", () => {
  it("동시 get-or-create 호출도 세션 레코드를 하나만 만든다", async () => {
    const [a, b, c] = await Promise.all([
      getOrCreateLatestSession("B1", "v"),
      getOrCreateLatestSession("B1", "v"),
      getOrCreateLatestSession("B1", "v")
    ]);
    expect(b.id).toBe(a.id);
    expect(c.id).toBe(a.id);
    expect(await db.sessionRecords.count()).toBe(1);
  });

  it("동시 get-or-create 호출도 주간 레코드를 하나만 만든다", async () => {
    const [a, b] = await Promise.all([
      getOrCreateLatestWeekly("Sunday1"),
      getOrCreateLatestWeekly("Sunday1")
    ]);
    expect(b.id).toBe(a.id);
    expect(await db.weeklyRecords.count()).toBe(1);
  });

  it("연속 생성 시 id가 충돌하지 않는다 (같은 밀리초 포함)", async () => {
    const rows = await Promise.all(
      Array.from({ length: 5 }, () => createSessionRecord("B1", "v"))
    );
    const ids = new Set(rows.map((r) => r.id));
    expect(ids.size).toBe(5);
    expect(await db.sessionRecords.count()).toBe(5);
  });

  it("첫 폴백 시드는 멱등이다 — 동시 호출에도 1건만 저장", async () => {
    const row = await createSessionRecord("B1", "v");
    const results = await Promise.all([
      seedAssistantIfEmpty(row.id, "첫 질문", "reflect"),
      seedAssistantIfEmpty(row.id, "첫 질문", "reflect"),
      seedAssistantIfEmpty(row.id, "첫 질문", "reflect")
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await db.coachMessages.where({ sessionId: row.id }).count()).toBe(1);
  });

  it("StrictMode(이중 마운트)에서도 B1 레코드는 1개만 생성된다", async () => {
    render(
      <StrictMode>
        <B1Session onExit={() => {}} />
      </StrictMode>
    );
    await screen.findByRole("button", { name: "세션 시작하기" });
    await waitFor(async () => {
      expect(await db.sessionRecords.count()).toBe(1);
    });
  });

  it("StrictMode에서도 주간 레코드는 1개만 생성된다", async () => {
    render(
      <StrictMode>
        <SundaySession onExit={() => {}} />
      </StrictMode>
    );
    await screen.findByRole("button", { name: "시작하기" });
    await waitFor(async () => {
      expect(await db.weeklyRecords.count()).toBe(1);
    });
  });

  it("StrictMode에서 코치 단계 복원 시 첫 폴백이 중복 저장되지 않는다", async () => {
    const row = await createSessionRecord("B1", "v");
    await updateSessionRecord(row.id, { currentStep: "coach", noticeText: "장면" });
    render(
      <StrictMode>
        <B1Session onExit={() => {}} />
      </StrictMode>
    );
    expect(await screen.findByText(/중요한 시작입니다/)).toBeInTheDocument();
    // 렌더 안정 후 DB에는 assistant 메시지 1건만
    await waitFor(async () => {
      const msgs = await db.coachMessages.where({ sessionId: row.id }).toArray();
      expect(msgs).toHaveLength(1);
      expect(msgs[0].role).toBe("assistant");
    });
    // 화면에도 한 번만 표시
    expect(screen.getAllByText(/중요한 시작입니다/)).toHaveLength(1);
  });
});
