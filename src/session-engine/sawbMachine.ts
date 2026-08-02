/**
 * SAWB(학생 웰빙·공정·포용 지각) 관찰 세션 단계 엔진 (순수 함수).
 * 화면 흐름: SAWB_관찰세션_프로토타입.html — 정렬→관찰→다시보기→성찰.
 * 평일 표준 흐름(B계열)과 달리 씨앗 단계가 없고, 별칭 입력이 인트로에 있다.
 * (완료 정의 차이는 DECISIONS_LOG 참조 — 연구자 검토 항목)
 */

export const SAWB_STEPS = [
  "intro",
  "attune",
  "notice",
  "reframe",
  "coach",
  "done"
] as const;

export type SawbStep = (typeof SAWB_STEPS)[number];

export interface SawbState {
  step: SawbStep;
  studentAlias: string;
  noticeText: string;
  reframeText: string;
}

/** 헤더 진행 바 표시용 (프로토타입 steps: 정렬·관찰·다시보기·성찰) */
export const sawbStepMap: Record<SawbStep, "attune" | "notice" | "reframe" | "reflect" | null> = {
  intro: null,
  attune: "attune",
  notice: "notice",
  reframe: "reframe",
  coach: "reflect",
  done: "reflect"
};

export function isSawbStep(v: string): v is SawbStep {
  return (SAWB_STEPS as readonly string[]).includes(v);
}

/** 프로토타입의 입력 게이트: 별칭 1자+, 관찰 8자+, 가설 5자+ */
export function canLeaveSawb(step: SawbStep, state: SawbState): boolean {
  switch (step) {
    case "intro":
      return state.studentAlias.trim().length > 0;
    case "notice":
      return state.noticeText.trim().length >= 8;
    case "reframe":
      return state.reframeText.trim().length >= 5;
    default:
      return true;
  }
}

export function nextSawbStep(step: SawbStep): SawbStep {
  const i = SAWB_STEPS.indexOf(step);
  return SAWB_STEPS[Math.min(i + 1, SAWB_STEPS.length - 1)];
}
