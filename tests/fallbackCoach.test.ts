import { describe, it, expect } from "vitest";
import {
  weekdayFallback,
  sundayFallback,
  WEEKDAY_MAX_ASSISTANT_RESPONSES,
  SUNDAY_MAX_ASSISTANT_RESPONSES,
  PROMPT_VERSION,
  FALLBACK_STATUS
} from "../src/modules/coach/fallbackCoach";

describe("임시 고정 폴백 코치", () => {
  it("평일은 정확히 3회, 순서 고정", () => {
    expect(WEEKDAY_MAX_ASSISTANT_RESPONSES).toBe(3);
    expect(weekdayFallback(0)).toContain("중요한 시작");
    expect(weekdayFallback(1)).toContain("어떤 경험이나 습관");
    expect(weekdayFallback(2)).toContain("씨앗으로 남기고");
    expect(weekdayFallback(3)).toBeNull();
    expect(weekdayFallback(-1)).toBeNull();
  });

  it("일요일은 최대 1회", () => {
    expect(SUNDAY_MAX_ASSISTANT_RESPONSES).toBe(1);
    expect(sundayFallback(0)).toContain("이번 주에도");
    expect(sundayFallback(1)).toBeNull();
  });

  it("연구자 승인 전 상태가 데이터에 표시된다", () => {
    expect(PROMPT_VERSION).toBe("fallback-v0.1");
    expect(FALLBACK_STATUS).toBe("TEMPORARY_REQUIRES_RESEARCHER_APPROVAL");
  });
});
