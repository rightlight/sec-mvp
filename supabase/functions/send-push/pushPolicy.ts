/**
 * M7 푸시 발송 정책 (순수 모듈 — Deno Edge Function과 Vitest가 공유).
 *
 * 결정(2026-08-01): 발송 시각은 기본값 자동 적용 + 설정에서 허용 목록 내 변경.
 * - 아침 허용: 07:00 / 07:30 / 08:00, 기본 07:30
 * - 저녁 허용: 19:00 / 20:00 / 21:00, 기본 20:00
 *
 * 종류(마스터 프롬프트 §4.2): 평일 아침 씨앗 1회 + 평일 저녁 세션 1회 + 일요일 세션 1회.
 * 일요일 알림은 아침 시각대에 발송, 토요일은 발송 없음, 재알림 없음.
 *
 * 프라이버시(§4.3): 발송 페이로드에는 kind만 담는다. 잠금화면 문구는
 * 클라이언트 서비스워커의 고정 문구 사전에서만 나온다 (씨앗·자유서술 전송 불가 구조).
 */

export const MORNING_OPTIONS = ["07:00", "07:30", "08:00"] as const;
export const EVENING_OPTIONS = ["19:00", "20:00", "21:00"] as const;
export const DEFAULT_MORNING = "07:30";
export const DEFAULT_EVENING = "20:00";

export type PushKind = "morning" | "evening" | "sunday";

export function isMorningOption(v: string): v is (typeof MORNING_OPTIONS)[number] {
  return (MORNING_OPTIONS as readonly string[]).includes(v);
}
export function isEveningOption(v: string): v is (typeof EVENING_OPTIONS)[number] {
  return (EVENING_OPTIONS as readonly string[]).includes(v);
}

/**
 * 주어진 참여자-로컬 시각에 발송할 종류를 판정한다.
 * @param localDay 0=일 … 6=토 (참여자 시간대 기준)
 * @param localHHMM 참여자 시간대의 "HH:MM"
 * @param windowMinutes 스케줄러 실행 간격 허용 창 (기본 30분: 실행 시각이 설정 시각을
 *        지나친 직후까지 포함). 창 시작은 설정 시각, 끝은 설정 시각+window 미만.
 */
export function duePushKind(
  localDay: number,
  localHHMM: string,
  morningTime: string,
  eveningTime: string,
  windowMinutes = 30
): PushKind | null {
  const inWindow = (target: string) => {
    const cur = toMin(localHHMM);
    const t = toMin(target);
    return cur >= t && cur < t + windowMinutes;
  };
  if (localDay === 6) return null; // 토요일 없음
  if (localDay === 0) return inWindow(morningTime) ? "sunday" : null; // 일요일 1회
  if (inWindow(morningTime)) return "morning";
  if (inWindow(eveningTime)) return "evening";
  return null;
}

function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** IANA 시간대 문자열로 현재 로컬 요일·시각 계산 (서버에서 사용) */
export function localNow(tz: string, now: Date = new Date()): { day: number; hhmm: string } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = fmt.formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const dayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const hour = get("hour") === "24" ? "00" : get("hour");
  return { day: dayMap[get("weekday")] ?? 1, hhmm: `${hour}:${get("minute")}` };
}
