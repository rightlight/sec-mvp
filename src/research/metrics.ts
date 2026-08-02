import { db } from "../db/database";
import { assertOutboxPayload } from "./outboxSchemas";

/**
 * 구조화 지표(마스터 프롬프트 §8). 첫 실행에서는 서버로 전송하지 않고
 * outbox에만 적재한다. 자유서술 원문은 절대 포함하지 않는다.
 */
export type ResearchSessionMetric = {
  pseudoId: string;
  sessionId: string;
  sessionDate: string;
  contentVersion: string;
  schemaVersion: string;

  started: boolean;
  completed: boolean;
  durationSeconds?: number;

  safetyNetUsed: boolean;
  safetyNetModalShown: boolean;
  attuneStatus?: "completed" | "skipped" | "interrupted";

  coachMode?: "ai" | "fallback" | "skipped";
  coachTurnCount?: number;
  promptVersion?: string;
  modelId?: string;

  mediaStatus?: "not_started" | "started" | "skipped" | "completed";
  mediaProgressRatio?: number;

  attuneSeconds?: number;
  noticeSeconds?: number;
  reframeSeconds?: number;
  coachSeconds?: number;
  noticeLength?: number;
  reframeLength?: number;
  seedLength?: number;
  startTimeBand?: "morning" | "day" | "evening" | "night";
  pushSentAt?: string;
  pushOpenedAt?: string;
  completedAt?: string;
  consentVersion?: string;
};

/**
 * 지표를 outbox에 적재만 한다 (전송 없음). clientRequestId로 중복 방지 준비.
 * pseudoId·consentVersion은 동의 시점의 프로필에서 채워 넣는다.
 */
export async function enqueueMetric(metric: ResearchSessionMetric): Promise<void> {
  const profile = await db.profile.get("local");
  const stamped: ResearchSessionMetric = {
    ...metric,
    pseudoId: profile?.pseudoId ?? metric.pseudoId,
    consentVersion: profile?.consentVersion ?? undefined
  };
  const payload = stamped as unknown as Record<string, unknown>;
  assertOutboxPayload("session_metric", payload); // M7: 런타임 봉인 — 실패 시 적재 안 됨
  await db.outbox.add({
    eventType: "session_metric",
    clientRequestId:
      globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random()}`,
    payload,
    createdAt: new Date().toISOString(),
    retryCount: 0
  });
}

/** M7: 푸시 열람 이벤트 적재 (종류·시각만 — 봉인 스키마 검증). */
export async function enqueuePushOpened(kind: "morning" | "evening" | "sunday"): Promise<void> {
  const profile = await db.profile.get("local");
  if (!profile?.pseudoId) return; // 동의 전 이벤트는 적재하지 않는다
  const payload: Record<string, unknown> = {
    pseudoId: profile.pseudoId,
    consentVersion: profile.consentVersion ?? undefined,
    kind,
    openedAt: new Date().toISOString()
  };
  assertOutboxPayload("push_event", payload);
  await db.outbox.add({
    eventType: "push_event",
    clientRequestId:
      globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random()}`,
    payload,
    createdAt: new Date().toISOString(),
    retryCount: 0
  });
}

async function enqueueSealed(
  eventType: string,
  payload: Record<string, unknown>
): Promise<void> {
  assertOutboxPayload(eventType, payload);
  await db.outbox.add({
    eventType,
    clientRequestId:
      globalThis.crypto?.randomUUID?.() ?? `req-${Date.now()}-${Math.random()}`,
    payload,
    createdAt: new Date().toISOString(),
    retryCount: 0
  });
}

/** 세션 직후 초단축 평가 적재 (숫자 응답만, 건너뛴 경우 호출하지 않음). */
export async function enqueueSessionRating(args: {
  sessionId: string;
  sessionDate: string;
  ratingVersion: string;
  rating?: number;
  weeklyItems?: number[];
}): Promise<void> {
  const profile = await db.profile.get("local");
  if (!profile?.pseudoId) return;
  await enqueueSealed("session_rating", {
    pseudoId: profile.pseudoId,
    consentVersion: profile.consentVersion ?? undefined,
    ...args
  });
}

/** 중도 이탈 보고 적재 (마지막 단계명·날짜만). */
export async function enqueueSessionAbandoned(args: {
  sessionId: string;
  sessionDate: string;
  abandonedStep: string;
}): Promise<void> {
  const profile = await db.profile.get("local");
  if (!profile?.pseudoId) return;
  await enqueueSealed("session_abandoned", {
    pseudoId: profile.pseudoId,
    consentVersion: profile.consentVersion ?? undefined,
    ...args
  });
}
