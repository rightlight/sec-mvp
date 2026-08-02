import { db, type ProfileRow } from "../db/database";
import {
  DEFAULT_MORNING,
  DEFAULT_EVENING
} from "../../supabase/functions/send-push/pushPolicy";

/**
 * 참여자 프로필 (로컬 단일 행, id="local").
 * 동의 시점에 가명 ID를 생성한다. 신원 정보는 어디에도 저장하지 않는다.
 */

const PROFILE_ID = "local";

export async function getProfile(): Promise<ProfileRow | undefined> {
  return db.profile.get(PROFILE_ID);
}

export async function hasConsented(): Promise<boolean> {
  const p = await getProfile();
  return Boolean(p?.consentedAt && p?.pseudoId);
}

/** 동의 기록: 가명 ID 생성 + 동의 버전·시각 저장. 이미 동의했다면 기존 행 유지. */
export async function recordConsent(consentVersion: string): Promise<ProfileRow> {
  const existing = await getProfile();
  if (existing?.consentedAt && existing.pseudoId) return existing;
  const now = new Date().toISOString();
  const row: ProfileRow = {
    id: PROFILE_ID,
    pseudoId:
      globalThis.crypto?.randomUUID?.() ??
      `p-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    consentVersion,
    consentedAt: now,
    notificationEnabled: false,
    // M7 결정: 기본 시각 자동 적용, 설정에서 허용 목록 내 변경 가능
    morningTime: DEFAULT_MORNING,
    eveningTime: DEFAULT_EVENING,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? "Asia/Seoul",
    createdAt: existing?.createdAt ?? now,
    updatedAt: now
  };
  await db.profile.put(row);
  return row;
}

/** 프로필 부분 갱신 (알림 설정 등) */
export async function updateProfile(
  patch: Partial<Pick<ProfileRow, "notificationEnabled" | "morningTime" | "eveningTime">>
): Promise<void> {
  const existing = await getProfile();
  if (!existing) return;
  await db.profile.put({ ...existing, ...patch, updatedAt: new Date().toISOString() });
}
