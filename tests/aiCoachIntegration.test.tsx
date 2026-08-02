import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "../src/db/database";

/**
 * M6b AI 경로 화면 통합 테스트.
 * 전송부(coachTransport)를 모킹해 Edge Function 호출을 흉내 낸다.
 * 검증: ① 화면에 AI 응답 표시 ② 요청에 pseudoId·기기정보가 없다
 *       ③ 완료 지표 coachMode=ai, modelId 포함
 */

const captured: Array<{ kind: string; context: Record<string, unknown>; messages: unknown[] }> =
  [];

vi.mock("../src/modules/coach/coachTransport", () => ({
  supabaseCoachTransport: () => ({
    async requestReply(
      kind: string,
      context: Record<string, unknown>,
      messages: unknown[]
    ) {
      captured.push({ kind, context, messages });
      return {
        text: `AI(${kind}) 첫 성찰 질문입니다. 오늘 어떤 것이 가장 마음에 남았나요?`,
        modelId: "claude-mock-9",
        promptVersion: "coach-v0.1-draft"
      };
    }
  })
}));

// vi.mock 이후에 화면을 import해야 모킹이 적용된다
const { SawbSession } = await import("../src/screens/sawb/SawbSession");

beforeEach(async () => {
  cleanup();
  captured.length = 0;
  await db.open();
  await Promise.all(db.tables.map((t) => t.clear()));
});

describe("AI 코치 경로 (전송부 모킹)", () => {
  it("SAWB: AI 응답 표시, 요청 페이로드에 식별자 없음, 지표 coachMode=ai·modelId 기록", async () => {
    const user = userEvent.setup();
    render(<SawbSession onExit={() => {}} />);
    await user.type(await screen.findByLabelText(/그 학생을 부를 별칭/), "창가 자리 아이");
    await user.click(screen.getByRole("button", { name: "시작하기" }));
    await user.click(screen.getByRole("button", { name: "준비됐어요" }));
    await user.type(screen.getByLabelText("오늘의 관찰 입력"), "복도 끝에 혼자 서 있었다");
    await user.click(screen.getByRole("button", { name: "다음" }));
    await user.type(screen.getByLabelText(/이 렌즈로 다시 본다면/), "타이밍을 못 잡는 것일 수도");
    await user.click(screen.getByRole("button", { name: "코치와 이야기하기" }));

    // AI 응답 표시
    expect(await screen.findByText(/AI\(sawb\) 첫 성찰 질문/)).toBeInTheDocument();

    // 요청 페이로드: 당일 컨텍스트만 — pseudoId·기기·연락처 키 자체가 없다
    expect(captured.length).toBe(1);
    const req = captured[0];
    expect(req.kind).toBe("sawb");
    expect(req.context.studentAlias).toBe("창가 자리 아이");
    expect(req.context.noticeText).toContain("복도 끝");
    const keys = Object.keys(req.context);
    expect(keys).not.toContain("pseudoId");
    expect(JSON.stringify(req)).not.toMatch(/pseudo|consent|device|school/i);

    // 사용자 답변 → 2번째 AI 응답
    await user.type(screen.getByLabelText("코치에게 답하기"), "마음이 쓰였어요");
    await user.click(screen.getByRole("button", { name: "보내기" }));
    await waitFor(() => expect(captured.length).toBe(2));
    // 이력에 사용자 메시지가 포함되어 전달된다
    const hist = captured[1].messages as Array<{ role: string; content: string }>;
    expect(hist.some((m) => m.role === "user" && m.content === "마음이 쓰였어요")).toBe(true);

    // 완료 → 지표
    await user.click(screen.getByRole("button", { name: "세션 마치기" }));
    await screen.findByText(/오늘도 지켰어요/);
    await waitFor(async () => {
      const out = await db.outbox.toArray();
      expect(out.length).toBe(1);
      expect(out[0].payload.coachMode).toBe("ai");
      expect(out[0].payload.modelId).toBe("claude-mock-9");
      expect(out[0].payload.promptVersion).toBe("coach-v0.1-draft");
      expect(out[0].payload.coachTurnCount).toBe(2);
      // 지표에는 여전히 자유서술이 없다
      const raw = JSON.stringify(out[0].payload);
      expect(raw).not.toContain("복도 끝");
      expect(raw).not.toContain("창가 자리 아이");
    });
  });
});
