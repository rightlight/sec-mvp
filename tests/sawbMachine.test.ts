import { describe, it, expect } from "vitest";
import {
  SAWB_STEPS,
  canLeaveSawb,
  nextSawbStep,
  isSawbStep,
  sawbStepMap,
  type SawbState
} from "../src/session-engine/sawbMachine";

const base: SawbState = { step: "intro", studentAlias: "", noticeText: "", reframeText: "" };

describe("SAWB 세션 엔진", () => {
  it("단계 순서: intro→attune→notice→reframe→coach→done", () => {
    expect(SAWB_STEPS).toEqual(["intro", "attune", "notice", "reframe", "coach", "done"]);
    expect(nextSawbStep("intro")).toBe("attune");
    expect(nextSawbStep("coach")).toBe("done");
    expect(nextSawbStep("done")).toBe("done"); // 끝에서 머무름
  });

  it("입력 게이트: 별칭 1자+, 관찰 8자+, 가설 5자+", () => {
    expect(canLeaveSawb("intro", base)).toBe(false);
    expect(canLeaveSawb("intro", { ...base, studentAlias: " 창가 자리 아이 " })).toBe(true);

    expect(canLeaveSawb("notice", { ...base, noticeText: "일곱자야요" })).toBe(false); // 5자
    expect(canLeaveSawb("notice", { ...base, noticeText: "복도 끝에 혼자 서 있었다" })).toBe(true);

    expect(canLeaveSawb("reframe", { ...base, reframeText: "네자다" })).toBe(false);
    expect(canLeaveSawb("reframe", { ...base, reframeText: "타이밍을 못 잡는 것일 수도" })).toBe(
      true
    );
  });

  it("게이트 없는 단계는 항상 통과, 진행 바 매핑과 스텝 판별", () => {
    expect(canLeaveSawb("attune", base)).toBe(true);
    expect(canLeaveSawb("coach", base)).toBe(true);
    expect(sawbStepMap.intro).toBeNull();
    expect(sawbStepMap.coach).toBe("reflect");
    expect(isSawbStep("reframe")).toBe(true);
    expect(isSawbStep("seed")).toBe(false); // SAWB에는 씨앗 단계가 없다
  });
});
