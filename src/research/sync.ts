import { db } from "../db/database";
import { getSupabase } from "../services/supabaseClient";

/**
 * M5 outbox 배달부.
 * - 전송 대상: outbox의 구조화 지표만 (원문은 전송 경로 자체가 없다)
 * - 멱등성: client_request_id UNIQUE + 중복 무시 upsert → 재전송해도 서버에 1건
 * - 실패: retryCount만 올리고 다음 기회(앱 시작/다음 완료)에 재시도
 * - 철회: 서버의 내 행 전체 삭제 (전체 삭제 버튼에서 로컬 소거 전에 호출)
 *
 * 테스트를 위해 전송부(MetricsTransport)를 주입식으로 분리했다.
 */

export type OutboundMetric = {
  client_request_id: string;
  pseudo_id: string;
  event_type: string;
  payload: Record<string, unknown>;
};

export interface MetricsTransport {
  /** 익명 세션 보장. 실패 시 null */
  ensureSession(): Promise<string | null>;
  /** 중복 무시 삽입. 성공 여부만 반환 */
  insertMetrics(rows: OutboundMetric[]): Promise<boolean>;
  /** 내 행 전체 삭제 (철회) */
  deleteAllMine(): Promise<boolean>;
  /** 익명 세션 종료 */
  signOut(): Promise<void>;
}

/** 실제 Supabase 전송부. env 미설정이면 null → 로컬 전용 모드 */
export function supabaseTransport(): MetricsTransport | null {
  const sb = getSupabase();
  if (!sb) return null;
  return {
    async ensureSession() {
      const { data } = await sb.auth.getSession();
      if (data.session) return data.session.user.id;
      const { data: anon, error } = await sb.auth.signInAnonymously();
      if (error || !anon.user) return null;
      return anon.user.id;
    },
    async insertMetrics(rows) {
      const { error } = await sb
        .from("session_metrics")
        .upsert(rows, { onConflict: "client_request_id", ignoreDuplicates: true });
      return !error;
    },
    async deleteAllMine() {
      const { data } = await sb.auth.getSession();
      const uid = data.session?.user.id;
      if (!uid) return true; // 세션이 없으면 서버에 내 행도 없다
      const { error } = await sb.from("session_metrics").delete().eq("auth_uid", uid);
      // M6b: 코치 사용량 카운터도 함께 삭제 (RLS: 자기 행 삭제만 허용)
      const { error: usageErr } = await sb.from("coach_usage").delete().eq("auth_uid", uid);
      // M7: 푸시 구독도 함께 삭제 (철회 후 어떤 알림도 발송되지 않도록)
      const { error: pushErr } = await sb
        .from("push_subscriptions")
        .delete()
        .eq("auth_uid", uid);
      return !error && !usageErr && !pushErr;
    },
    async signOut() {
      await sb.auth.signOut();
    }
  };
}

/** outbox → 서버 전송. 성공한 행은 outbox에서 제거, 실패는 retryCount 증가. */
export async function flushOutbox(
  transport: MetricsTransport | null = supabaseTransport()
): Promise<{ sent: number; failed: number }> {
  if (!transport) return { sent: 0, failed: 0 };
  if (typeof navigator !== "undefined" && navigator.onLine === false)
    return { sent: 0, failed: 0 };
  const rows = await db.outbox.toArray();
  if (rows.length === 0) return { sent: 0, failed: 0 };
  const uid = await transport.ensureSession();
  if (!uid) return { sent: 0, failed: rows.length };
  const outbound: OutboundMetric[] = rows.map((r) => ({
    client_request_id: r.clientRequestId,
    pseudo_id: String((r.payload as { pseudoId?: string }).pseudoId ?? "unknown"),
    event_type: r.eventType,
    payload: r.payload
  }));
  const ok = await transport.insertMetrics(outbound);
  if (ok) {
    await db.outbox.bulkDelete(rows.map((r) => r.id!));
    return { sent: rows.length, failed: 0 };
  }
  await Promise.all(
    rows.map((r) => db.outbox.update(r.id!, { retryCount: r.retryCount + 1 }))
  );
  return { sent: 0, failed: rows.length };
}

/** 철회의 서버 절차: 내 지표 전체 삭제 + 세션 종료. 로컬 전용 모드면 true. */
export async function withdrawFromServer(
  transport: MetricsTransport | null = supabaseTransport()
): Promise<boolean> {
  if (!transport) return true;
  const uid = await transport.ensureSession();
  if (uid === null) return false;
  const ok = await transport.deleteAllMine();
  await transport.signOut();
  return ok;
}
