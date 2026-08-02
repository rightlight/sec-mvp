import Dexie, { type EntityTable } from "dexie";

/** 마스터 프롬프트 §7 로컬 데이터 모델. 원문은 로컬(IndexedDB)에만 저장한다. */

export const SCHEMA_VERSION = "local-v1";

export type AttuneStatus = "completed" | "skipped" | "interrupted";
export type CoachMode = "ai" | "fallback" | "skipped";
export type MediaStatus = "not_started" | "started" | "skipped" | "completed";

export interface ProfileRow {
  id: string; // 고정 "local"
  pseudoId: string | null;
  consentVersion: string | null;
  consentedAt: string | null;
  notificationEnabled: boolean;
  morningTime: string | null;
  eveningTime: string | null;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecordRow {
  id: string; // 예: B1-1720000000000
  sessionId: string; // B1
  sessionDate: string; // YYYY-MM-DD
  contentVersion: string;
  schemaVersion: string;
  currentStep: string;
  noticeText: string;
  /**
   * SAWB 세션의 학생 별칭 (자유입력·학생 관련 → 암호화 대상, 서버 전송 금지).
   * 비인덱스 필드라 Dexie 스키마 버전 상향 없이 추가 가능. B계열 기록에는 undefined.
   */
  studentAlias?: string;
  safetyNetUsed: boolean;
  /** 중도 이탈 보고 완료 플래그 (비인덱스, 2026-08-01 채택분) */
  abandonReported?: boolean;
  safetyNetModalShown: boolean;
  reframeInputs: string[];
  seedText: string;
  attuneStatus: AttuneStatus | null;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
}

export interface WeeklyRecordRow {
  id: string; // 예: Sunday1-1720000000000
  weekId: string; // 예: 2026-W29
  sessionId: string; // Sunday1
  currentStep: string;
  sourceSeedText: string;
  selectedSessionIds: string[];
  /** 프로토타입의 '씨앗 되새김' 입력(선택). 패턴 알아차림 입력은 weeklyReflectionText. */
  seedReviewText: string;
  weeklyReflectionText: string;
  nextWeekSeedText: string;
  mediaStatus: MediaStatus;
  mediaProgressRatio: number;
  startedAt: string;
  completedAt: string | null;
  updatedAt: string;
  /** 중도 이탈 보고 완료 플래그 (비인덱스) */
  abandonReported?: boolean;
}

export interface CoachMessageRow {
  id?: number;
  sessionId: string; // sessionRecords.id 또는 weeklyRecords.id
  role: "assistant" | "user";
  text: string;
  stage: string;
  /** assistant 메시지의 생성 경로 (M6b). 지표 coach_mode 산정에 사용. 비인덱스. */
  mode?: "ai" | "fallback";
  /** AI 응답의 모델 ID (M6b). 로컬 기록용 — 지표에는 modelId 필드로 전송. */
  modelId?: string;
  createdAt: string;
}

export interface OutboxRow {
  id?: number;
  eventType: string;
  clientRequestId: string;
  payload: Record<string, unknown>; // 구조화 지표만. 자유서술 원문 금지.
  createdAt: string;
  retryCount: number;
}

export interface MetaRow {
  id: string;
  value: unknown; // 예: AES-GCM 키 원본(ArrayBuffer)
}

export class SecDatabase extends Dexie {
  profile!: EntityTable<ProfileRow, "id">;
  sessionRecords!: EntityTable<SessionRecordRow, "id">;
  weeklyRecords!: EntityTable<WeeklyRecordRow, "id">;
  coachMessages!: EntityTable<CoachMessageRow, "id">;
  outbox!: EntityTable<OutboxRow, "id">;
  meta!: EntityTable<MetaRow, "id">;

  constructor() {
    super("sec-mvp");
    this.version(1).stores({
      profile: "id",
      sessionRecords: "id, sessionId, sessionDate, updatedAt, completedAt",
      weeklyRecords: "id, weekId, sessionId, updatedAt",
      coachMessages: "++id, sessionId, createdAt",
      outbox: "++id, eventType, createdAt"
    });
    // M4: 암호화 키 보관용 meta 테이블 추가 (기존 테이블 스키마 변경 없음 → 데이터 보존)
    this.version(2).stores({
      meta: "id"
    });
  }
}

export const db = new SecDatabase();
