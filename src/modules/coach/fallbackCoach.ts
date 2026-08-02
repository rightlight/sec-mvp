import fallbacks from "../../content/fallbacks.json";

/**
 * 첫 실행(M0~M3)에서는 실제 Anthropic API를 호출하지 않는다.
 * 승인된 임시 고정 폴백 문구만 순서대로 제공한다 (coach_mode = fallback).
 * 문구 상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL / fallback-v0.1
 */

export const PROMPT_VERSION = fallbacks.version; // "fallback-v0.1"
export const FALLBACK_STATUS = fallbacks.status;

export const WEEKDAY_MAX_ASSISTANT_RESPONSES = 3;
export const SUNDAY_MAX_ASSISTANT_RESPONSES = 1;

const b1Sequence: string[] = fallbacks.B1;
const sundaySequence: string[] = fallbacks.Sunday1;
const sawbSequence: string[] = fallbacks.SAWB1;

/** n번째(0부터) 평일 폴백 응답. 상한 초과 시 null. */
export function weekdayFallback(index: number): string | null {
  if (index < 0 || index >= WEEKDAY_MAX_ASSISTANT_RESPONSES) return null;
  return b1Sequence[index] ?? null;
}

/** 일요일 폴백 응답 (최대 1회). */
export function sundayFallback(index: number): string | null {
  if (index < 0 || index >= SUNDAY_MAX_ASSISTANT_RESPONSES) return null;
  return sundaySequence[index] ?? null;
}

/** SAWB 관찰 세션 폴백 응답 (평일 정책과 동일하게 최대 3회). */
export function sawbFallback(index: number): string | null {
  if (index < 0 || index >= WEEKDAY_MAX_ASSISTANT_RESPONSES) return null;
  return sawbSequence[index] ?? null;
}
