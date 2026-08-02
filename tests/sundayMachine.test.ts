import { describe, it, expect } from "vitest";
import {
  SUNDAY_STEPS,
  canFinishSunday,
  canSelectMore,
  RECORD_SELECTION_MAX
} from "../src/session-engine/sundayMachine";

describe("일요일 세션 엔진", () => {
  it("단계 순서가 콘텐츠 JSON steps와 일치한다", () => {
    expect(SUNDAY_STEPS).toEqual([
      "intro", "mindfulness", "seed_review", "record_selection",
      "pattern_reflection", "next_week_seed", "done"
    ]);
  });

  it("다음 주 씨앗은 필수다", () => {
    expect(canFinishSunday("")).toBe(false);
    expect(canFinishSunday("  ")).toBe(false);
    expect(canFinishSunday("아침 첫 시선")).toBe(true);
  });

  it("기록 선택은 최대 3개", () => {
    expect(RECORD_SELECTION_MAX).toBe(3);
    expect(canSelectMore(["a", "b"])).toBe(true);
    expect(canSelectMore(["a", "b", "c"])).toBe(false);
  });
});
