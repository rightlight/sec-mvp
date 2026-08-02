import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";
import { App } from "../src/app/App";
import { recordConsent, hasConsented, getProfile } from "../src/services/profile";
import { CONSENT_VERSION, CONSENT_STATUS } from "../src/content/consent";
import { buildResearchExport, buildPersonalExport } from "../src/services/export";
import {
  createSessionRecord,
  updateSessionRecord,
  completeSessionRecord
} from "../src/db/repositories/sessionRepo";
import { addCoachMessage } from "../src/db/repositories/coachRepo";
import { enqueueMetric } from "../src/research/metrics";
import { resetCryptoCache } from "../src/services/crypto";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
  resetCryptoCache();
});

describe("연구 동의 게이트", () => {
  it("동의 문구는 승인 전 임시 상태로 표시되어 있다", () => {
    expect(CONSENT_STATUS).toBe("TEMPORARY_REQUIRES_RESEARCHER_APPROVAL");
    expect(CONSENT_VERSION).toMatch(/^consent-v/);
  });

  it("동의 전에는 세션 진입 불가, 체크 후 동의하면 런처가 열린다", async () => {
    const user = userEvent.setup();
    render(<App />);
    // 게이트: 동의 화면
    expect(await screen.findByText("연구 참여 동의")).toBeInTheDocument();
    expect(screen.queryByText(/B1 · 주의는 선택적이다/)).not.toBeInTheDocument();
    const agree = screen.getByRole("button", { name: "동의하고 시작하기" });
    expect(agree).toBeDisabled();
    await user.click(screen.getByRole("checkbox"));
    expect(agree).toBeEnabled();
    await user.click(agree);
    // 런처 진입 + 프로필 생성
    expect(await screen.findByText(/B1 · 주의는 선택적이다/)).toBeInTheDocument();
    const p = await getProfile();
    expect(p?.pseudoId).toBeTruthy();
    expect(p?.consentVersion).toBe(CONSENT_VERSION);
    expect(p?.consentedAt).toBeTruthy();
  });

  it("동의 후 재시작(재마운트)하면 동의 화면을 건너뛴다", async () => {
    await recordConsent(CONSENT_VERSION);
    render(<App />);
    expect(await screen.findByText(/B1 · 주의는 선택적이다/)).toBeInTheDocument();
    expect(screen.queryByText("연구 참여 동의")).not.toBeInTheDocument();
  });

  it("중복 동의 호출은 기존 가명 ID를 유지한다", async () => {
    const a = await recordConsent(CONSENT_VERSION);
    const b = await recordConsent(CONSENT_VERSION);
    expect(b.pseudoId).toBe(a.pseudoId);
    expect(await hasConsented()).toBe(true);
  });
});

describe("데이터 내보내기", () => {
  async function makeData() {
    await recordConsent(CONSENT_VERSION);
    const row = await createSessionRecord("B1", "v");
    await updateSessionRecord(row.id, { noticeText: "민감한 관찰 원문" });
    await completeSessionRecord(row.id, "민감한 씨앗 원문");
    await addCoachMessage(row.id, "user", "민감한 대화 원문", "reflect");
    await enqueueMetric({
      pseudoId: "ignored",
      sessionId: "B1",
      sessionDate: "2026-07-17",
      contentVersion: "v",
      schemaVersion: "local-v1",
      started: true,
      completed: true,
      safetyNetUsed: false,
      safetyNetModalShown: false
    });
    return row;
  }

  it("연구 제출용 파일에는 자유서술 원문이 없다 (평문·암호문 모두)", async () => {
    await makeData();
    const research = JSON.stringify(await buildResearchExport());
    expect(research).not.toContain("민감한");
    expect(research).not.toContain("enc:v1:");
    expect(research).toContain("research_metrics");
    // 구조화 지표는 있다
    expect(research).toContain("sessionSummaries");
    expect(research).toContain("safetyNetUsed");
  });

  it("연구 제출용에는 동의 시점의 가명 ID·동의 버전이 들어간다", async () => {
    await makeData();
    const p = await getProfile();
    const research = await buildResearchExport();
    expect(research.pseudoId).toBe(p?.pseudoId);
    expect(research.consentVersion).toBe(CONSENT_VERSION);
  });

  it("본인 보관용에는 복호화된 원문이 있고, 제출용 아님이 명시된다", async () => {
    await makeData();
    const personal = await buildPersonalExport();
    const s = JSON.stringify(personal);
    expect(s).toContain("민감한 관찰 원문");
    expect(s).toContain("민감한 씨앗 원문");
    expect(s).toContain("민감한 대화 원문");
    expect(personal.exportType).toBe("personal_full_copy");
    expect(String(personal.note)).toContain("연구자 제출용이 아닙니다");
  });

  it("지표(outbox)에는 프로필의 가명 ID가 찍힌다", async () => {
    await makeData();
    const p = await getProfile();
    const out = await db.outbox.toArray();
    expect(out).toHaveLength(1);
    expect((out[0].payload as { pseudoId: string }).pseudoId).toBe(p?.pseudoId);
    expect((out[0].payload as { consentVersion: string }).consentVersion).toBe(CONSENT_VERSION);
  });
});
