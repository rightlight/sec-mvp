import { getSupabase } from "./supabaseClient";
import { getProfile, updateProfile } from "./profile";
import {
  DEFAULT_MORNING,
  DEFAULT_EVENING
} from "../../supabase/functions/send-push/pushPolicy";

/**
 * M7 푸시 구독 서비스.
 * - VAPID 공개키(VITE_VAPID_PUBLIC_KEY)와 Supabase env가 모두 있어야 활성화.
 *   없으면 모든 함수가 조용히 no-op → 완전 로컬 모드 유지.
 * - 서버(push_subscriptions)에는 구독 엔드포인트·키, 가명 ID, 발송 시각, 시간대만 저장.
 *   자유서술·씨앗은 어떤 형태로도 서버 푸시 경로에 실리지 않는다.
 */

export function pushConfigured(): boolean {
  return Boolean(
    import.meta.env.VITE_VAPID_PUBLIC_KEY &&
      getSupabase() &&
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** 권한 요청 + 구독 + 서버 등록. 성공 여부 반환. */
export async function enablePush(): Promise<boolean> {
  if (!pushConfigured()) return false;
  const sb = getSupabase()!;
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return false;

  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(
        import.meta.env.VITE_VAPID_PUBLIC_KEY as string
      )
    }));

  const { data: session } = await sb.auth.getSession();
  if (!session.session) {
    const { error } = await sb.auth.signInAnonymously();
    if (error) return false;
  }
  const profile = await getProfile();
  if (!profile?.pseudoId) return false;

  const json = sub.toJSON();
  const { error } = await sb.from("push_subscriptions").upsert(
    {
      endpoint: sub.endpoint,
      p256dh: json.keys?.p256dh ?? "",
      auth: json.keys?.auth ?? "",
      pseudo_id: profile.pseudoId,
      morning_time: profile.morningTime ?? DEFAULT_MORNING,
      evening_time: profile.eveningTime ?? DEFAULT_EVENING,
      timezone: profile.timezone ?? "Asia/Seoul",
      enabled: true
    },
    { onConflict: "endpoint" }
  );
  if (error) return false;
  await updateProfile({ notificationEnabled: true });
  return true;
}

/** 발송 시각 변경을 서버 구독 행에 반영 (구독이 없으면 프로필만 갱신됨) */
export async function syncPushTimes(): Promise<void> {
  if (!pushConfigured()) return;
  const sb = getSupabase()!;
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const profile = await getProfile();
  await sb
    .from("push_subscriptions")
    .update({
      morning_time: profile?.morningTime ?? DEFAULT_MORNING,
      evening_time: profile?.eveningTime ?? DEFAULT_EVENING,
      timezone: profile?.timezone ?? "Asia/Seoul"
    })
    .eq("endpoint", sub.endpoint);
}

/** 구독 해지 + 서버 행 삭제 */
export async function disablePush(): Promise<void> {
  await updateProfile({ notificationEnabled: false });
  if (!pushConfigured()) return;
  const sb = getSupabase()!;
  const reg = await navigator.serviceWorker.ready.catch(() => null);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await sb.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe().catch(() => undefined);
}
