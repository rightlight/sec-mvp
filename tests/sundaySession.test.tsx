import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";
import { SundaySession } from "../src/screens/sunday/SundaySession";
import {
  createSessionRecord,
  completeSessionRecord,
  updateSessionRecord
} from "../src/db/repositories/sessionRepo";
import { latestWeeklyRecord } from "../src/db/repositories/weeklyRepo";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

async function seedWeek() {
  const a = await createSessionRecord("B1", "v");
  await updateSessionRecord(a.id, { noticeText: "창밖을 본 아이" });
  await completeSessionRecord(a.id, "교실 문 앞 첫 시선");
  return a;
}

describe("일요일 세션 흐름", () => {
  it("인트로에 실제 최신 씨앗이 표시된다", async () => {
    await seedWeek();
    render(<SundaySession onExit={() => {}} />);
    expect(
      await screen.findByText("“내일 나는 교실 문 앞 첫 시선을(를) 보겠다.”")
    ).toBeInTheDocument();
  });

  it("완료된 평일 기록이 없으면 빈 상태 문구가 표시된다", async () => {
    render(<SundaySession onExit={() => {}} />);
    expect(
      await screen.findByText("이번 주에 완료된 평일 기록이 아직 없어요.")
    ).toBeInTheDocument();
  });

  it("미디어 건너뛰기 시 skipped가 저장된다", async () => {
    const user = userEvent.setup();
    render(<SundaySession onExit={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "시작하기" }));
    await user.click(screen.getByRole("button", { name: "건너뛰기" }));
    // seed_review로 진행
    expect(
      screen.getByRole("heading", { name: /그 렌즈로 무엇이 보였나요/ })
    ).toBeInTheDocument();
    await waitFor(async () => {
      const rec = await latestWeeklyRecord("Sunday1");
      expect(rec?.mediaStatus).toBe("skipped");
    });
  });

  it("전체 흐름: 기록 선택→폴백 코치→씨앗 필수→완료(nextWeekSeedText 저장)", async () => {
    await seedWeek();
    const user = userEvent.setup();
    render(<SundaySession onExit={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "시작하기" }));
    await user.click(screen.getByRole("button", { name: "건너뛰기" }));
    await user.click(screen.getByRole("button", { name: "적었어요 →" }));
    // 실제 B1 기록 카드가 표시된다
    const card = await screen.findByRole("button", { name: /창밖을 본 아이/ });
    await user.click(card);
    expect(card).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "다음 →" }));
    // 일요일 폴백 1회
    expect(await screen.findByText(/이번 주에도 교실의 순간들을/)).toBeInTheDocument();
    // 선택한 기록이 나란히 표시된다
    expect(screen.getByText("“창밖을 본 아이”")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "다음 →" }));
    // 다음 주 씨앗은 필수
    const closeBtn = screen.getByRole("button", { name: "한 주 닫기" });
    expect(closeBtn).toBeDisabled();
    await user.type(
      screen.getByLabelText("다음 주의 씨앗 입력 (필수)"),
      "아침 첫 인사"
    );
    await user.click(screen.getByRole("button", { name: "한 주 닫기" }));
    expect(await screen.findByText("한 주를 잘 닫았습니다")).toBeInTheDocument();
    const rec = await latestWeeklyRecord("Sunday1");
    expect(rec?.completedAt).not.toBeNull();
    expect(rec?.nextWeekSeedText).toBe("아침 첫 인사");
    expect(rec?.selectedSessionIds).toHaveLength(1);
  });

  it("재마운트 후 단계와 입력이 복원된다", async () => {
    const user = userEvent.setup();
    render(<SundaySession onExit={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "시작하기" }));
    await user.click(screen.getByRole("button", { name: "건너뛰기" }));
    await user.type(
      screen.getByLabelText("씨앗 되새김 입력 (선택)"),
      "금요일의 장면"
    );
    await waitFor(async () => {
      const rec = await latestWeeklyRecord("Sunday1");
      expect(rec?.seedReviewText).toBe("금요일의 장면");
    });
    cleanup();
    render(<SundaySession onExit={() => {}} />);
    expect(await screen.findByLabelText("씨앗 되새김 입력 (선택)")).toHaveValue(
      "금요일의 장면"
    );
  });
});
