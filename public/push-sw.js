/* M7 푸시 핸들러 — vite-plugin-pwa(generateSW)의 importScripts로 포함된다.
 * 프라이버시 원칙(마스터 프롬프트 §4.3):
 * - 표시 문구는 아래 고정 사전에서만 나온다. 서버 payload에는 kind만 있다.
 * - payload에 다른 텍스트가 실려 와도 무시한다 (자유서술이 잠금화면에 노출될 경로 차단).
 * 문구 사전은 src/content/pushCopy.ts의 사본 — 변경 시 두 곳을 함께 수정 (테스트가 일치 검증).
 * 상태: TEMPORARY_REQUIRES_RESEARCHER_APPROVAL (아침 문구만 명세 확정본)
 */

const PUSH_COPY = {
  morning: {
    title: "🌱 어제 심은 씨앗이 도착했어요",
    body: "앱을 열어 오늘의 씨앗을 확인해 보세요."
  },
  evening: {
    title: "오늘의 10분, 준비되어 있어요",
    body: "교실의 한 장면을 함께 돌아볼 시간이에요."
  },
  sunday: {
    title: "산처럼 서서, 한 주를 돌아볼 시간",
    body: "일요일 회고 세션이 준비되어 있어요."
  }
};

self.addEventListener("push", (event) => {
  let kind = "morning";
  try {
    const data = event.data ? event.data.json() : {};
    if (data && (data.kind === "evening" || data.kind === "sunday")) kind = data.kind;
  } catch (e) {
    /* payload 파싱 실패 시 아침 기본 문구 */
  }
  const copy = PUSH_COPY[kind];
  event.waitUntil(
    self.registration.showNotification(copy.title, {
      body: copy.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      tag: "sec-" + kind, // 같은 종류는 최신 1개만
      data: { kind }
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const kind = (event.notification.data && event.notification.data.kind) || "morning";
  const url = "/?push=" + kind;
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if ("focus" in c) {
          c.navigate(url);
          return c.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});
