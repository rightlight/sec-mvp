import { describe, it, expect } from "vitest";
import {
  WEEKDAY_STEPS,
  canLeave,
  nextStep,
  isWeekdayStep,
  stepMap
} from "../src/session-engine/weekdayMachine";

const base = { step: "notice" as const, noticeText: "", applyText: "", seedText: "" };

describe("평일 세션 엔진", () => {
  it("단계 순서가 명세와 일치한다", () => {
    expect(WEEKDAY_STEPS).toEqual([
      "home", "attune", "notice", "reframe", "apply", "coach", "seed", "done"
    ]);
  });

  it("빈 관찰 입력은 차단한다", () => {
    expect(canLeave("notice", { ...base, noticeText: "" })).toBe(false);
    expect(canLeave("notice", { ...base, noticeText: "   " })).toBe(false);
    expect(canLeave("notice", { ...base, noticeText: "장면" })).toBe(true);
  });

  it("적용 입력은 필수다", () => {
    expect(canLeave("apply", { ...base, applyText: "" })).toBe(false);
    expect(canLeave("apply", { ...base, applyText: "뒷줄" })).toBe(true);
  });

  it("씨앗 입력은 필수다", () => {
    expect(canLeave("seed", { ...base, seedText: "" })).toBe(false);
    expect(canLeave("seed", { ...base, seedText: "교실 문" })).toBe(true);
  });

  it("nextStep은 순차 진행한다", () => {
    expect(nextStep("home")).toBe("attune");
    expect(nextStep("seed")).toBe("done");
    expect(nextStep("done")).toBe("done");
  });

  it("stepMap이 진행 점 순서와 정합한다", () => {
    expect(stepMap.coach).toBe("reflect");
    expect(stepMap.apply).toBe("reframe");
    expect(isWeekdayStep("coach")).toBe(true);
    expect(isWeekdayStep("nope")).toBe(false);
  });
});
