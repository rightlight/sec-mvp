import { describe, it, expect, beforeEach } from "vitest";
import { db } from "../src/db/database";
import {
  encryptText,
  decryptText,
  isEncrypted,
  resetCryptoCache
} from "../src/services/crypto";
import {
  createSessionRecord,
  updateSessionRecord,
  completeSessionRecord,
  latestSessionRecord
} from "../src/db/repositories/sessionRepo";
import { createWeeklyRecord, updateWeeklyRecord, latestWeeklyRecord } from "../src/db/repositories/weeklyRepo";
import { addCoachMessage, coachMessagesFor } from "../src/db/repositories/coachRepo";

beforeEach(async () => {
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
  resetCryptoCache();
});

describe("AES-GCM 암호화 계층 (M4)", () => {
  it("암호화-복호화 왕복이 원문을 보존한다 (한국어 포함)", async () => {
    const plain = "4교시, ○○이가 창밖을 봤다. 🌱";
    const enc = await encryptText(plain);
    expect(isEncrypted(enc)).toBe(true);
    expect(enc).not.toContain("창밖");
    expect(await decryptText(enc)).toBe(plain);
  });

  it("같은 원문도 매번 다른 암호문(IV 무작위)", async () => {
    const a = await encryptText("같은 문장");
    const b = await encryptText("같은 문장");
    expect(a).not.toBe(b);
    expect(await decryptText(a)).toBe(await decryptText(b));
  });

  it("빈 문자열과 기존 평문(M0~M3 데이터)은 그대로 통과한다", async () => {
    expect(await encryptText("")).toBe("");
    expect(await decryptText("")).toBe("");
    expect(await decryptText("옛 평문 기록")).toBe("옛 평문 기록");
  });

  it("세션 기록: 저장 시점(at rest)에는 암호문, 저장소 경유 읽기는 평문", async () => {
    const row = await createSessionRecord("B1", "v");
    await updateSessionRecord(row.id, { noticeText: "민감한 관찰 원문" });
    await completeSessionRecord(row.id, "민감한 씨앗 원문");
    // 저장소를 우회해 Dexie에서 직접 읽으면 암호문이어야 한다
    const raw = await db.sessionRecords.get(row.id);
    expect(isEncrypted(raw!.noticeText)).toBe(true);
    expect(isEncrypted(raw!.seedText)).toBe(true);
    expect(JSON.stringify(raw)).not.toContain("민감한");
    // 저장소 경유 읽기는 평문
    const viaRepo = await latestSessionRecord("B1");
    expect(viaRepo?.noticeText).toBe("민감한 관찰 원문");
    expect(viaRepo?.seedText).toBe("민감한 씨앗 원문");
  });

  it("주간 기록·코치 대화도 at rest 암호문이다", async () => {
    const w = await createWeeklyRecord("Sunday1");
    await updateWeeklyRecord(w.id, {
      seedReviewText: "되새김 원문",
      nextWeekSeedText: "다음 주 원문"
    });
    const rawW = await db.weeklyRecords.get(w.id);
    expect(isEncrypted(rawW!.seedReviewText)).toBe(true);
    expect(isEncrypted(rawW!.nextWeekSeedText)).toBe(true);
    expect((await latestWeeklyRecord("Sunday1"))?.seedReviewText).toBe("되새김 원문");

    await addCoachMessage(w.id, "user", "고민 원문", "weekly_reflection");
    const rawC = await db.coachMessages.where({ sessionId: w.id }).toArray();
    expect(isEncrypted(rawC[0].text)).toBe(true);
    expect((await coachMessagesFor(w.id))[0].text).toBe("고민 원문");
  });

  it("구조화 필드(단계·상태·ID)는 평문으로 유지된다", async () => {
    const row = await createSessionRecord("B1", "v");
    await updateSessionRecord(row.id, { currentStep: "notice", attuneStatus: "skipped" });
    const raw = await db.sessionRecords.get(row.id);
    expect(raw!.currentStep).toBe("notice");
    expect(raw!.attuneStatus).toBe("skipped");
    expect(raw!.sessionId).toBe("B1");
  });
});
