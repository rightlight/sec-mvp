import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";
import { SawbSession } from "../src/screens/sawb/SawbSession";
import { latestSessionRecord } from "../src/db/repositories/sessionRepo";

beforeEach(async () => {
  cleanup();
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

async function toCoach(user: ReturnType<typeof userEvent.setup>) {
  render(<SawbSession onExit={() => {}} />);
  await user.type(await screen.findByLabelText(/그 학생을 부를 별칭/), "창가 자리 아이");
  await user.click(screen.getByRole("button", { name: "시작하기" }));
  await user.click(screen.getByRole("button", { name: "준비됐어요" }));
  await user.type(
    screen.getByLabelText("오늘의 관찰 입력"),
    "점심시간에 혼자 복도 끝에 서 있었다"
  );
  await user.click(screen.getByRole("button", { name: "다음" }));
  await user.type(
    screen.getByLabelText(/이 렌즈로 다시 본다면/),
    "끼어들 타이밍을 못 잡는 것일 수도"
  );
  await user.click(screen.getByRole("button", { name: "코치와 이야기하기" }));
}

describe("SAWB 화면 흐름", () => {
  it("별칭이 비어 있으면 시작 버튼이 비활성화된다", async () => {
    const user = userEvent.setup();
    render(<SawbSession onExit={() => {}} />);
    const start = await screen.findByRole("button", { name: "시작하기" });
    expect(start).toBeDisabled();
    await user.type(screen.getByLabelText(/그 학생을 부를 별칭/), "창가 자리 아이");
    expect(start).toBeEnabled();
  });

  it("관찰 8자 미만·가설 5자 미만은 다음으로 못 넘어간다", async () => {
    const user = userEvent.setup();
    render(<SawbSession onExit={() => {}} />);
    await user.type(await screen.findByLabelText(/그 학생을 부를 별칭/), "그늘");
    await user.click(screen.getByRole("button", { name: "시작하기" }));
    await user.click(screen.getByRole("button", { name: "준비됐어요" }));
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "짧다");
    expect(screen.getByRole("button", { name: "다음" })).toBeDisabled();
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), " 조금 더 길게 적는다");
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.type(screen.getByLabelText(/이 렌즈로 다시 본다면/), "네자다");
    expect(screen.getByRole("button", { name: "코치와 이야기하기" })).toBeDisabled();
  });

  it("코치 진입 시 첫 폴백 1개, 응답 상한 3회 후 입력창이 닫힌다", async () => {
    const user = userEvent.setup();
    await toCoach(user);
    // 첫 폴백
    expect(await screen.findByText(/그 자체가 쉽지 않은 일입니다/)).toBeInTheDocument();
    // 2번째, 3번째 응답
    await user.type(screen.getByLabelText("코치에게 답하기"), "마음이 쓰였어요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(screen.getByText(/하나의 가설로 남겨두어도/)).toBeInTheDocument());
    await user.type(screen.getByLabelText("코치에게 답하기"), "내일 쉬는 시간을 볼게요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await waitFor(() =>
      expect(screen.getByText(/어떤 순간을 눈여겨보고 싶으신가요/)).toBeInTheDocument()
    );
    // 상한 도달 → 입력창 대신 안내
    expect(screen.queryByLabelText("코치에게 답하기")).not.toBeInTheDocument();
    expect(screen.getByText("오늘의 대화는 여기까지예요.")).toBeInTheDocument();
  });

  it("세션 마치기 → 완료 저장, 지표에 자유서술·별칭이 없다", async () => {
    const user = userEvent.setup();
    await toCoach(user);
    await screen.findByText(/그 자체가 쉽지 않은 일입니다/);
    await user.click(screen.getByRole("button", { name: "세션 마치기" }));
    expect(await screen.findByText(/오늘도 지켰어요/)).toBeInTheDocument();

    const rec = await latestSessionRecord("SAWB1");
    expect(rec?.completedAt).not.toBeNull();
    expect(rec?.studentAlias).toBe("창가 자리 아이");
    expect(rec?.noticeText).toContain("복도 끝");

    // outbox 지표: 구조화 값만 — 원문·별칭 문자열이 어디에도 없어야 한다
    const out = await db.outbox.toArray();
    expect(out.length).toBe(1);
    const raw = JSON.stringify(out[0].payload);
    expect(raw).not.toContain("복도 끝");
    expect(raw).not.toContain("타이밍");
    expect(raw).not.toContain("창가 자리 아이");
    expect(out[0].payload.sessionId).toBe("SAWB1");
    expect(out[0].payload.completed).toBe(true);
    expect(out[0].payload.coachMode).toBe("fallback");
  });

  it("새로고침(재마운트) 후 단계·입력·별칭·대화가 복원되고 폴백이 중복되지 않는다", async () => {
    const user = userEvent.setup();
    await toCoach(user);
    await screen.findByText(/그 자체가 쉽지 않은 일입니다/);
    cleanup();

    render(<SawbSession onExit={() => {}} />);
    // coach 단계로 복원, 별칭·대화 유지
    expect(await screen.findByRole("heading", { name: "코치와 나누기" })).toBeInTheDocument();
    const firsts = await screen.findAllByText(/그 자체가 쉽지 않은 일입니다/);
    expect(firsts.length).toBe(1); // 멱등 시드 — 중복 없음
    const rec = await latestSessionRecord("SAWB1");
    expect(rec?.currentStep).toBe("coach");
    expect(rec?.studentAlias).toBe("창가 자리 아이");
  });

  it("별칭·관찰·가설이 로컬에 암호화되어 저장된다 (원시 행에 평문 없음)", async () => {
    const user = userEvent.setup();
    await toCoach(user);
    await waitFor(async () => {
      const rawRows = await db.sessionRecords.where({ sessionId: "SAWB1" }).toArray();
      const raw = JSON.stringify(rawRows);
      expect(raw).not.toContain("창가 자리 아이");
      expect(raw).not.toContain("복도 끝");
      expect(rawRows[0].studentAlias?.startsWith("enc:v1:")).toBe(true);
    });
  });
});
