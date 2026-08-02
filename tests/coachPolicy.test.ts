import { describe, it, expect } from "vitest";
import {
  buildSystemPrompt,
  limitDecision,
  truncateHistory,
  isCoachKind,
  PER_SESSION_CAP,
  TOTAL_CAP_PER_PARTICIPANT,
  MAX_HISTORY_MESSAGES
} from "../supabase/functions/coach-respond/coachPolicy";

describe("코치 정책 (서버·클라이언트 공유)", () => {
  it("세션별 상한: 평일·SAWB 3회, 일요일 1회, 전체 100회", () => {
    expect(PER_SESSION_CAP.weekday).toBe(3);
    expect(PER_SESSION_CAP.sawb).toBe(3);
    expect(PER_SESSION_CAP.sunday).toBe(1);
    expect(TOTAL_CAP_PER_PARTICIPANT).toBe(100);
    expect(limitDecision("weekday", 2, 10)).toBe("ok");
    expect(limitDecision("weekday", 3, 10)).toBe("session_limit");
    expect(limitDecision("sunday", 1, 10)).toBe("session_limit");
    expect(limitDecision("weekday", 0, 100)).toBe("total_limit");
  });

  it("이력은 최근 5개만 유지한다", () => {
    const msgs = Array.from({ length: 9 }, (_, i) => ({
      role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
      content: `m${i}`
    }));
    const t = truncateHistory(msgs);
    expect(t.length).toBe(MAX_HISTORY_MESSAGES);
    expect(t[0].content).toBe("m4");
    expect(t[4].content).toBe("m8");
  });

  it("시스템 프롬프트: 세션 컨텍스트는 포함하되 금지 식별자는 개념적으로 없다", () => {
    const p = buildSystemPrompt("sawb", {
      studentAlias: "창가 자리 아이",
      noticeText: "복도 끝에 서 있었다",
      reframeText: "타이밍을 못 잡는 것일 수도"
    });
    expect(p).toContain("진단하거나 단정하지 않습니다");
    expect(p).toContain("창가 자리 아이");
    expect(p).toContain("복도 끝에 서 있었다");
    // pseudoId·학교·연락처·기기 정보를 담는 자리 자체가 없다
    expect(p).not.toMatch(/pseudo|학교명|연락처|기기/);

    const w = buildSystemPrompt("weekday", {
      noticeText: "관찰",
      reframeText: "적용",
      bridgeQuestion: "내 손전등은 주로 어디를 비추는 편일까요?"
    });
    expect(w).toContain("검증");
    expect(w).toContain("절대 금지");
    expect(w).toContain("손전등");

    const s = buildSystemPrompt("sunday", {
      weekSeed: "씨앗",
      weekLogs: ["기록1", "기록2"],
      seedReviewText: "되새김"
    });
    expect(s).toContain("주간 회고");
    expect(s).toContain("기록1");
    expect(s).toContain("검증→요약→열린 질문");
  });

  it("kind 판별", () => {
    expect(isCoachKind("weekday")).toBe(true);
    expect(isCoachKind("sawb")).toBe(true);
    expect(isCoachKind("sunday")).toBe(true);
    expect(isCoachKind("b1")).toBe(false);
  });
});
