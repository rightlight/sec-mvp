import { db, SCHEMA_VERSION, type SessionRecordRow } from "../database";
import { encryptText, decryptText, encryptTexts, decryptTexts } from "../../services/crypto";

/**
 * 평일 세션 저장소.
 * M4: 자유서술 필드(noticeText, reframeInputs, seedText)는 이 경계에서
 * AES-GCM으로 암호화되어 저장되고, 읽을 때 복호화된다.
 * 호출부(화면·테스트)는 항상 평문만 다룬다.
 */

const nowIso = () => new Date().toISOString();
const newId = (sessionId: string) =>
  `${sessionId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
/** updatedAt 동률일 때도 순서가 흔들리지 않도록 id로 2차 정렬 */
const byLatest = (a: SessionRecordRow, b: SessionRecordRow) =>
  a.updatedAt === b.updatedAt ? (a.id < b.id ? 1 : -1) : a.updatedAt < b.updatedAt ? 1 : -1;
const today = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

async function decryptRow(row: SessionRecordRow): Promise<SessionRecordRow> {
  return {
    ...row,
    noticeText: await decryptText(row.noticeText),
    seedText: await decryptText(row.seedText),
    reframeInputs: await decryptTexts(row.reframeInputs),
    studentAlias:
      typeof row.studentAlias === "string" ? await decryptText(row.studentAlias) : undefined
  };
}

export async function createSessionRecord(
  sessionId: string,
  contentVersion: string
): Promise<SessionRecordRow> {
  const row: SessionRecordRow = {
    id: newId(sessionId),
    sessionId,
    sessionDate: today(),
    contentVersion,
    schemaVersion: SCHEMA_VERSION,
    currentStep: "home",
    noticeText: "",
    safetyNetUsed: false,
    safetyNetModalShown: false,
    reframeInputs: [],
    seedText: "",
    attuneStatus: null,
    startedAt: nowIso(),
    completedAt: null,
    updatedAt: nowIso()
  };
  await db.sessionRecords.add(row);
  return row;
}

/** 가장 최근에 갱신된 해당 세션 기록(완료 여부 무관). 복호화된 평문 반환. */
export async function latestSessionRecord(
  sessionId: string
): Promise<SessionRecordRow | undefined> {
  const rows = await db.sessionRecords.where({ sessionId }).toArray();
  rows.sort(byLatest);
  return rows[0] ? decryptRow(rows[0]) : undefined;
}

/**
 * 최신 기록이 있으면 반환, 없으면 생성 — 트랜잭션으로 직렬화해
 * StrictMode 이중 마운트·중복 탭에서도 빈 레코드가 중복 생성되지 않게 한다.
 */
export async function getOrCreateLatestSession(
  sessionId: string,
  contentVersion: string
): Promise<SessionRecordRow> {
  const row = await db.transaction("rw", db.sessionRecords, async () => {
    const rows = await db.sessionRecords.where({ sessionId }).toArray();
    rows.sort(byLatest);
    if (rows[0]) return rows[0];
    const fresh: SessionRecordRow = {
      id: newId(sessionId),
      sessionId,
      sessionDate: today(),
      contentVersion,
      schemaVersion: SCHEMA_VERSION,
      currentStep: "home",
      noticeText: "",
      safetyNetUsed: false,
      safetyNetModalShown: false,
      reframeInputs: [],
      seedText: "",
      attuneStatus: null,
      startedAt: nowIso(),
      completedAt: null,
      updatedAt: nowIso()
    };
    await db.sessionRecords.add(fresh);
    return fresh;
  });
  return decryptRow(row);
}

export async function updateSessionRecord(
  id: string,
  patch: Partial<SessionRecordRow>
): Promise<void> {
  const enc: Partial<SessionRecordRow> = { ...patch };
  if (typeof patch.noticeText === "string") enc.noticeText = await encryptText(patch.noticeText);
  if (typeof patch.seedText === "string") enc.seedText = await encryptText(patch.seedText);
  if (typeof patch.studentAlias === "string")
    enc.studentAlias = await encryptText(patch.studentAlias);
  if (patch.reframeInputs) enc.reframeInputs = await encryptTexts(patch.reframeInputs);
  await db.sessionRecords.update(id, { ...enc, updatedAt: nowIso() });
}

/** 완료 정의: seedText 저장 시점 (마스터 프롬프트 §2.1) */
export async function completeSessionRecord(id: string, seedText: string): Promise<void> {
  await db.sessionRecords.update(id, {
    seedText: await encryptText(seedText),
    currentStep: "done",
    completedAt: nowIso(),
    updatedAt: nowIso()
  });
}

/**
 * 씨앗 없는 완료 (SAWB 프로토타입: '세션 마치기' 시점이 완료 정의).
 * 평일 표준(씨앗 저장 시점)과의 차이는 DECISIONS_LOG 참조.
 */
export async function markSessionCompleted(id: string): Promise<void> {
  await db.sessionRecords.update(id, {
    currentStep: "done",
    completedAt: nowIso(),
    updatedAt: nowIso()
  });
}

/** 완료된 평일 기록 전체(최신순). 일요일 세션에서 사용. 복호화된 평문 반환. */
export async function completedWeekdayRecords(): Promise<SessionRecordRow[]> {
  const rows = await db.sessionRecords
    .filter((r) => r.completedAt !== null)
    .toArray();
  rows.sort((a, b) => ((a.completedAt ?? "") < (b.completedAt ?? "") ? 1 : -1));
  return Promise.all(rows.map(decryptRow));
}

export async function getSessionRecord(id: string): Promise<SessionRecordRow | undefined> {
  const row = await db.sessionRecords.get(id);
  return row ? decryptRow(row) : undefined;
}
