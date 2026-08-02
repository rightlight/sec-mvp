import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";
import { B1Session } from "../src/screens/b1/B1Session";
import { latestSessionRecord } from "../src/db/repositories/sessionRepo";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

async function toNotice(user: ReturnType<typeof userEvent.setup>) {
  render(<B1Session onExit={() => {}} />);
  await user.click(await screen.findByRole("button", { name: "세션 시작하기" }));
  await user.click(screen.getByRole("button", { name: "오늘은 건너뛸게요" }));
}

describe("B1 화면 흐름", () => {
  it("홈에서 시작 → attune 건너뛰기 시 skipped 기록", async () => {
    const user = userEvent.setup();
    await toNotice(user);
    expect(
      screen.getByRole("heading", { name: /오늘 교실에서의/ })
    ).toBeInTheDocument();
    await waitFor(async () => {
      const rec = await latestSessionRecord("B1");
      expect(rec?.attuneStatus).toBe("skipped");
    });
  });

  it("빈 관찰 입력은 다음 버튼이 비활성화된다", async () => {
    const user = userEvent.setup();
    await toNotice(user);
    expect(screen.getByRole("button", { name: /렌즈 꺼내기/ })).toBeDisabled();
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "장면 하나");
    expect(screen.getByRole("button", { name: /렌즈 꺼내기/ })).toBeEnabled();
  });

  it("안전망: 모달 노출·연습 장면 사용이 기록되고 흐름은 동일하다", async () => {
    const user = userEvent.setup();
    await toNotice(user);
    await user.click(screen.getByRole("button", { name: "오늘은 교실 관찰이 어려웠어요" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "그래도 연습 장면으로 할게요" })
    );
    expect(screen.getByText(/발표 순서가 다가오자/)).toBeVisible();
    await waitFor(async () => {
      const rec = await latestSessionRecord("B1");
      expect(rec?.safetyNetModalShown).toBe(true);
      expect(rec?.safetyNetUsed).toBe(true);
    });
    // 이후 흐름 동일: 입력하면 다음으로 진행 가능
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "공책 모서리");
    expect(screen.getByRole("button", { name: /렌즈 꺼내기/ })).toBeEnabled();
  });

  it("전체 흐름: 관찰→렌즈→적용→폴백 코치→씨앗→완료(seedText 저장)", async () => {
    const user = userEvent.setup();
    await toNotice(user);
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "턱을 괴고 창밖");
    await user.click(screen.getByRole("button", { name: /렌즈 꺼내기/ }));
    expect(screen.getByText(/주의는 카메라가 아니라/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "내 장면에 비춰보기" }));
    await user.type(screen.getByLabelText("손전등 밖에 있던 것 입력"), "뒷줄 아이");
    await user.click(screen.getByRole("button", { name: "코치와 이야기하기" }));
    // 폴백 1회차가 즉시 표시된다 (coach_mode=fallback)
    expect(await screen.findByText(/중요한 시작입니다/)).toBeInTheDocument();
    // 사용자 답변은 선택 — 답하면 2회차 폴백
    await user.type(screen.getByLabelText("코치에게 보낼 메시지"), "잘 모르겠어요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    expect(await screen.findByText(/어떤 경험이나 습관/)).toBeInTheDocument();
    // 2회 응답 후 씨앗 CTA 노출 (프로토타입 동작)
    await user.click(screen.getByRole("button", { name: /내일의 씨앗 심으러 가기/ }));
    expect(screen.getByRole("button", { name: "씨앗 심기" })).toBeDisabled();
    await user.type(screen.getByLabelText("내일의 씨앗 입력"), "교실 문 앞 첫 시선");
    await user.click(screen.getByRole("button", { name: "씨앗 심기" }));
    expect(await screen.findByText(/오늘의 씨앗을/)).toBeInTheDocument();
    expect(
      screen.getByText('"내일 나는 교실 문 앞 첫 시선을(를) 보겠다."')
    ).toBeInTheDocument();
    const rec = await latestSessionRecord("B1");
    expect(rec?.completedAt).not.toBeNull();
    expect(rec?.seedText).toBe("교실 문 앞 첫 시선");
  });

  it("코치 응답은 3회로 제한되고 이후 입력이 비활성화된다", async () => {
    const user = userEvent.setup();
    await toNotice(user);
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "장면");
    await user.click(screen.getByRole("button", { name: /렌즈 꺼내기/ }));
    await user.click(screen.getByRole("button", { name: "내 장면에 비춰보기" }));
    await user.type(screen.getByLabelText("손전등 밖에 있던 것 입력"), "무언가");
    await user.click(screen.getByRole("button", { name: "코치와 이야기하기" }));
    await screen.findByText(/중요한 시작입니다/);
    await user.type(screen.getByLabelText("코치에게 보낼 메시지"), "1");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await screen.findByText(/어떤 경험이나 습관/);
    await user.type(screen.getByLabelText("코치에게 보낼 메시지"), "2");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await screen.findByText(/씨앗으로 남기고/);
    expect(screen.getByLabelText("코치에게 보낼 메시지")).toBeDisabled();
    expect(screen.getByRole("button", { name: "보내기" })).toBeDisabled();
  });

  it("새로고침(재마운트) 후 단계와 입력이 복원된다", async () => {
    const user = userEvent.setup();
    await toNotice(user);
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "복원될 관찰");
    // debounce 저장 대기
    await waitFor(async () => {
      const rec = await latestSessionRecord("B1");
      expect(rec?.noticeText).toBe("복원될 관찰");
    });
    cleanup();
    render(<B1Session onExit={() => {}} />);
    expect(await screen.findByLabelText("오늘의 관찰 입력")).toHaveValue("복원될 관찰");
  });
});
