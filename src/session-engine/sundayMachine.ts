/** 일요일 주간 회고 단계 엔진. 09_SUNDAY_CONTENT.json steps 기준 */

export const SUNDAY_STEPS = [
  "intro",
  "mindfulness",
  "seed_review",
  "record_selection",
  "pattern_reflection",
  "next_week_seed",
  "done"
] as const;

export type SundayStep = (typeof SUNDAY_STEPS)[number];

export function isSundayStep(v: string): v is SundayStep {
  return (SUNDAY_STEPS as readonly string[]).includes(v);
}

export function sundayStepIndex(step: SundayStep): number {
  return SUNDAY_STEPS.indexOf(step);
}

/** 다음 주 씨앗은 필수, 회고는 선택 (마스터 프롬프트 §2.2) */
export function canFinishSunday(nextWeekSeedText: string): boolean {
  return nextWeekSeedText.trim().length > 0;
}

/** 선택 기록은 0~3개 */
export const RECORD_SELECTION_MAX = 3;
export function canSelectMore(selected: string[]): boolean {
  return selected.length < RECORD_SELECTION_MAX;
}
