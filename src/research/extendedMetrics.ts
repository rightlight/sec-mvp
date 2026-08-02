/**
 * 확장 지표 유틸 (2026-08-01 권장안 채택분).
 * - 단계 체류시간: 화면 전환 시 누적. 4버킷(attune/notice/reframe/coach)으로 축약.
 * - 시각대: 정확한 시각 대신 4구간 범주만 (재식별 위험 축소).
 * 한계(문서화): 체류시간은 한 번의 실행 안에서 측정되며, 새로고침으로
 * 세션을 이어가면 이전 실행분은 포함되지 않는다 → 필드는 optional.
 */

export type StepBucket = "attune" | "notice" | "reframe" | "coach";
export type TimeBand = "morning" | "day" | "evening" | "night";

/** 세션 단계명 → 시간 버킷 (해당 없으면 null: home·seed·done 등) */
export function bucketOf(step: string): StepBucket | null {
  if (step === "attune") return "attune";
  if (step === "notice") return "notice";
  if (step === "reframe" || step === "apply") return "reframe";
  if (step === "coach") return "coach";
  return null;
}

export interface StepTimer {
  current: string;
  enteredAt: number;
  acc: Partial<Record<StepBucket, number>>;
}

export function startStepTimer(step: string, now: number = Date.now()): StepTimer {
  return { current: step, enteredAt: now, acc: {} };
}

/** 전환 시 호출: 직전 단계 체류를 누적하고 다음 단계로 */
export function advanceStepTimer(t: StepTimer, next: string, now: number = Date.now()): void {
  const b = bucketOf(t.current);
  if (b) t.acc[b] = (t.acc[b] ?? 0) + Math.max(0, Math.round((now - t.enteredAt) / 1000));
  t.current = next;
  t.enteredAt = now;
}

/** 지표 필드 형태로 반환 (측정된 버킷만) */
export function stepSeconds(t: StepTimer): {
  attuneSeconds?: number;
  noticeSeconds?: number;
  reframeSeconds?: number;
  coachSeconds?: number;
} {
  return {
    ...(t.acc.attune !== undefined ? { attuneSeconds: t.acc.attune } : {}),
    ...(t.acc.notice !== undefined ? { noticeSeconds: t.acc.notice } : {}),
    ...(t.acc.reframe !== undefined ? { reframeSeconds: t.acc.reframe } : {}),
    ...(t.acc.coach !== undefined ? { coachSeconds: t.acc.coach } : {})
  };
}

/** 로컬 시각 → 4구간 (05–11 아침 / 11–17 낮 / 17–22 저녁 / 22–05 밤) */
export function timeBandOf(d: Date = new Date()): TimeBand {
  const h = d.getHours();
  if (h >= 5 && h < 11) return "morning";
  if (h >= 11 && h < 17) return "day";
  if (h >= 17 && h < 22) return "evening";
  return "night";
}
