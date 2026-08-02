import { z } from "zod";

/**
 * M7: outbox 페이로드 런타임 봉인.
 * IRB 문서 부록 A·B의 기술("자유 문자열을 배제한 화이트리스트 스키마로만 전송")을
 * 타입·테스트 수준을 넘어 런타임에서 강제한다.
 *
 * 원칙:
 * - strictObject: 화이트리스트 밖의 키가 있으면 전송 큐 적재 자체가 실패한다.
 * - 문자열 필드는 전부 "시스템 생성 값"만: enum, ISO 날짜/시각, 버전·ID 패턴.
 *   자유 입력이 들어올 수 있는 형태(무제약 string)는 존재하지 않는다.
 */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/); // YYYY-MM-DD
const isoDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T[0-9:.+-]+Z?$/);
/** 시스템 토큰: 공백 없는 짧은 식별자·버전 문자열 (uuid, B1, sawb-prototype-v1, claude-sonnet-4-6 등) */
const sysToken = z.string().max(64).regex(/^[A-Za-z0-9][A-Za-z0-9._:-]*$/);

export const sessionMetricSchema = z
  .object({
    pseudoId: sysToken,
    sessionId: sysToken,
    sessionDate: z.union([isoDate, z.literal("")]),
    contentVersion: sysToken,
    schemaVersion: z.union([sysToken, z.literal("")]),

    started: z.boolean(),
    completed: z.boolean(),
    durationSeconds: z.number().int().min(0).max(86400).optional(),

    safetyNetUsed: z.boolean(),
    safetyNetModalShown: z.boolean(),
    attuneStatus: z.enum(["completed", "skipped", "interrupted"]).optional(),

    coachMode: z.enum(["ai", "fallback", "skipped"]).optional(),
    coachTurnCount: z.number().int().min(0).max(10).optional(),
    promptVersion: sysToken.optional(),
    modelId: sysToken.optional(),

    mediaStatus: z.enum(["not_started", "started", "skipped", "completed"]).optional(),
    mediaProgressRatio: z.number().min(0).max(1).optional(),

    attuneSeconds: z.number().int().min(0).max(7200).optional(),
    noticeSeconds: z.number().int().min(0).max(7200).optional(),
    reframeSeconds: z.number().int().min(0).max(7200).optional(),
    coachSeconds: z.number().int().min(0).max(7200).optional(),
    noticeLength: z.number().int().min(0).max(20000).optional(),
    reframeLength: z.number().int().min(0).max(20000).optional(),
    seedLength: z.number().int().min(0).max(20000).optional(),
    startTimeBand: z.enum(["morning", "day", "evening", "night"]).optional(),

    pushSentAt: isoDateTime.optional(),
    pushOpenedAt: isoDateTime.optional(),
    completedAt: isoDateTime.optional(),
    consentVersion: sysToken.optional()
  })
  .strict();

/** M7 푸시 열람 이벤트 — 종류·시각만. 자유 문자열 자리 없음. */
export const pushEventSchema = z
  .object({
    pseudoId: sysToken,
    consentVersion: sysToken.optional(),
    kind: z.enum(["morning", "evening", "sunday"]),
    openedAt: isoDateTime
  })
  .strict();

/** 세션 직후 평가 — 1~5 숫자 응답만. 문항 텍스트는 전송되지 않는다. */
export const sessionRatingSchema = z
  .object({
    pseudoId: sysToken,
    consentVersion: sysToken.optional(),
    sessionId: sysToken,
    sessionDate: z.union([isoDate, z.literal("")]),
    ratingVersion: sysToken,
    rating: z.number().int().min(1).max(5).optional(),
    weeklyItems: z.array(z.number().int().min(1).max(5)).max(5).optional()
  })
  .strict();

/** 중도 이탈 보고 — 마지막 단계명(시스템 enum 성격의 토큰)과 날짜만. */
export const sessionAbandonedSchema = z
  .object({
    pseudoId: sysToken,
    consentVersion: sysToken.optional(),
    sessionId: sysToken,
    sessionDate: z.union([isoDate, z.literal("")]),
    abandonedStep: sysToken
  })
  .strict();

export const outboxSchemas: Record<string, z.ZodTypeAny> = {
  session_metric: sessionMetricSchema,
  push_event: pushEventSchema,
  session_rating: sessionRatingSchema,
  session_abandoned: sessionAbandonedSchema
};

/**
 * 적재 전 검증. 실패 시 예외 — 자유서술이 섞인 페이로드는 큐에 들어갈 수 없다.
 * (연구 지표 유실보다 원문 유출 방지가 우선이라는 결정에 따른다)
 */
export function assertOutboxPayload(
  eventType: string,
  payload: Record<string, unknown>
): void {
  const schema = outboxSchemas[eventType];
  if (!schema) throw new Error(`unknown outbox eventType: ${eventType}`);
  const r = schema.safeParse(payload);
  if (!r.success) {
    throw new Error(`outbox payload rejected (${eventType}): ${r.error.issues[0]?.message}`);
  }
}
