/** B1 평일 세션 단계 엔진 (순수 함수). 화면 흐름: 마스터 프롬프트 §2.1 */

export const WEEKDAY_STEPS = [
  "home",
  "attune",
  "notice",
  "reframe",
  "apply",
  "coach",
  "seed",
  "done"
] as const;

export type WeekdayStep = (typeof WEEKDAY_STEPS)[number];

export interface WeekdayState {
  step: WeekdayStep;
  noticeText: string;
  applyText: string;
  seedText: string;
}

/** 진행 점(dot) 표시용: 프로토타입 stepMap과 동일 */
export const stepMap: Record<WeekdayStep, "attune" | "notice" | "reframe" | "reflect" | null> = {
  home: null,
  attune: "attune",
  notice: "notice",
  reframe: "reframe",
  apply: "reframe",
  coach: "reflect",
  seed: "reflect",
  done: "reflect"
};

export function isWeekdayStep(v: string): v is WeekdayStep {
  return (WEEKDAY_STEPS as readonly string[]).includes(v);
}

/** 다음 단계로 넘어갈 수 있는지: 필수 입력 게이트 */
export function canLeave(step: WeekdayStep, state: WeekdayState): boolean {
  switch (step) {
    case "notice":
      return state.noticeText.trim().length > 0; // 관찰 입력 필수 (빈 입력만 차단)
    case "apply":
      return state.applyText.trim().length > 0; // 적용 입력 필수
    case "seed":
      return state.seedText.trim().length > 0; // 씨앗 필수
    default:
      return true;
  }
}

export function nextStep(step: WeekdayStep): WeekdayStep {
  const i = WEEKDAY_STEPS.indexOf(step);
  return WEEKDAY_STEPS[Math.min(i + 1, WEEKDAY_STEPS.length - 1)];
}
