import { db, type WeeklyRecordRow } from "../database";
import { encryptText, decryptText } from "../../services/crypto";

/**
 * 주간(일요일) 기록 저장소.
 * M4: 자유서술 필드(sourceSeedText, seedReviewText, weeklyReflectionText,
 * nextWeekSeedText)는 이 경계에서 AES-GCM으로 암호화된다.
 */

const nowIso = () => new Date().toISOString();
const newId = (sessionId: string) =>
  `${sessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const byLatest = (a: WeeklyRecordRow, b: WeeklyRecordRow) =>
  a.updatedAt === b.updatedAt ? (a.id < b.id ? 1 : -1) : a.updatedAt < b.updatedAt ? 1 : -1;

/** ISO 주차 ID (예: 2026-W29) */
export function isoWeekId(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

async function decryptRow(row: WeeklyRecordRow): Promise<WeeklyRecordRow> {
  return {
    ...row,
    sourceSeedText: await decryptText(row.sourceSeedText),
    seedReviewText: await decryptText(row.seedReviewText),
    weeklyReflectionText: await decryptText(row.weeklyReflectionText),
    nextWeekSeedText: await decryptText(row.nextWeekSeedText)
  };
}

export async function createWeeklyRecord(sessionId: string): Promise<WeeklyRecordRow> {
  const row: WeeklyRecordRow = {
    id: newId(sessionId),
    weekId: isoWeekId(),
    sessionId,
    currentStep: "intro",
    sourceSeedText: "",
    selectedSessionIds: [],
    seedReviewText: "",
    weeklyReflectionText: "",
    nextWeekSeedText: "",
    mediaStatus: "not_started",
    mediaProgressRatio: 0,
    startedAt: nowIso(),
    completedAt: null,
    updatedAt: nowIso()
  };
  await db.weeklyRecords.add(row);
  return row;
}

export async function latestWeeklyRecord(
  sessionId: string
): Promise<WeeklyRecordRow | undefined> {
  const rows = await db.weeklyRecords.where({ sessionId }).toArray();
  rows.sort(byLatest);
  return rows[0] ? decryptRow(rows[0]) : undefined;
}

/** 최신 주간 기록이 있으면 반환, 없으면 생성 (트랜잭션 직렬화 — 중복 생성 방지) */
export async function getOrCreateLatestWeekly(sessionId: string): Promise<WeeklyRecordRow> {
  const row = await db.transaction("rw", db.weeklyRecords, async () => {
    const rows = await db.weeklyRecords.where({ sessionId }).toArray();
    rows.sort(byLatest);
    if (rows[0]) return rows[0];
    const fresh: WeeklyRecordRow = {
      id: newId(sessionId),
      weekId: isoWeekId(),
      sessionId,
      currentStep: "intro",
      sourceSeedText: "",
      selectedSessionIds: [],
      seedReviewText: "",
      weeklyReflectionText: "",
      nextWeekSeedText: "",
      mediaStatus: "not_started",
      mediaProgressRatio: 0,
      startedAt: nowIso(),
      completedAt: null,
      updatedAt: nowIso()
    };
    await db.weeklyRecords.add(fresh);
    return fresh;
  });
  return decryptRow(row);
}

export async function updateWeeklyRecord(
  id: string,
  patch: Partial<WeeklyRecordRow>
): Promise<void> {
  const enc: Partial<WeeklyRecordRow> = { ...patch };
  if (typeof patch.sourceSeedText === "string")
    enc.sourceSeedText = await encryptText(patch.sourceSeedText);
  if (typeof patch.seedReviewText === "string")
    enc.seedReviewText = await encryptText(patch.seedReviewText);
  if (typeof patch.weeklyReflectionText === "string")
    enc.weeklyReflectionText = await encryptText(patch.weeklyReflectionText);
  if (typeof patch.nextWeekSeedText === "string")
    enc.nextWeekSeedText = await encryptText(patch.nextWeekSeedText);
  await db.weeklyRecords.update(id, { ...enc, updatedAt: nowIso() });
}

/** 완료 정의: nextWeekSeedText 저장 시점 (마스터 프롬프트 §2.2) */
export async function completeWeeklyRecord(id: string, nextWeekSeedText: string): Promise<void> {
  await db.weeklyRecords.update(id, {
    nextWeekSeedText: await encryptText(nextWeekSeedText),
    currentStep: "done",
    completedAt: nowIso(),
    updatedAt: nowIso()
  });
}
