import { describe, it, expect, beforeEach } from "vitest";
import { db } from "../src/db/database";
import { enqueueMetric } from "../src/research/metrics";
import { flushOutbox, withdrawFromServer, type MetricsTransport, type OutboundMetric } from "../src/research/sync";
import { recordConsent } from "../src/services/profile";
import { CONSENT_VERSION } from "../src/content/consent";

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

function fakeTransport(opts?: { failInsert?: boolean; failSession?: boolean }) {
  const inserted: OutboundMetric[] = [];
  let deleted = false;
  let signedOut = false;
  const t: MetricsTransport = {
    async ensureSession() {
      return opts?.failSession ? null : "uid-1";
    },
    async insertMetrics(rows) {
      if (opts?.failInsert) return false;
      inserted.push(...rows);
      return true;
    },
    async deleteAllMine() {
      deleted = true;
      return true;
    },
    async signOut() {
      signedOut = true;
    }
  };
  return { t, inserted, isDeleted: () => deleted, isSignedOut: () => signedOut };
}

async function seedMetric() {
  await recordConsent(CONSENT_VERSION);
  await enqueueMetric({
    pseudoId: "x",
    sessionId: "B1",
    sessionDate: "2026-07-20",
    contentVersion: "v",
    schemaVersion: "local-v1",
    started: true,
    completed: true,
    safetyNetUsed: false,
    safetyNetModalShown: false
  });
}

describe("M5 outbox 배달부", () => {
  it("전송 성공 시 outbox가 비워지고 가명 ID·멱등 키가 실린다", async () => {
    await seedMetric();
    const { t, inserted } = fakeTransport();
    const res = await flushOutbox(t);
    expect(res).toEqual({ sent: 1, failed: 0 });
    expect(await db.outbox.count()).toBe(0);
    expect(inserted).toHaveLength(1);
    expect(inserted[0].client_request_id).toBeTruthy();
    expect(inserted[0].pseudo_id).not.toBe("unknown");
    expect(inserted[0].event_type).toBe("session_metric");
    // 원문 필드가 실릴 수 없다: payload는 구조화 지표 그대로
    expect(JSON.stringify(inserted[0].payload)).not.toContain("noticeText");
  });

  it("전송 실패 시 outbox는 남고 retryCount만 오른다", async () => {
    await seedMetric();
    const { t } = fakeTransport({ failInsert: true });
    const res = await flushOutbox(t);
    expect(res).toEqual({ sent: 0, failed: 1 });
    const rows = await db.outbox.toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0].retryCount).toBe(1);
  });

  it("세션 확보 실패 시 아무것도 지우지 않는다", async () => {
    await seedMetric();
    const { t } = fakeTransport({ failSession: true });
    const res = await flushOutbox(t);
    expect(res.failed).toBe(1);
    expect(await db.outbox.count()).toBe(1);
  });

  it("로컬 전용 모드(전송부 없음)에서는 무동작이다", async () => {
    await seedMetric();
    const res = await flushOutbox(null);
    expect(res).toEqual({ sent: 0, failed: 0 });
    expect(await db.outbox.count()).toBe(1);
  });

  it("철회는 서버 삭제 후 세션을 종료한다", async () => {
    const { t, isDeleted, isSignedOut } = fakeTransport();
    expect(await withdrawFromServer(t)).toBe(true);
    expect(isDeleted()).toBe(true);
    expect(isSignedOut()).toBe(true);
  });

  it("로컬 전용 모드의 철회는 항상 성공이다", async () => {
    expect(await withdrawFromServer(null)).toBe(true);
  });
});
