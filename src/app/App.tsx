import { useEffect, useState } from "react";
import { B1Session } from "../screens/b1/B1Session";
import { SundaySession } from "../screens/sunday/SundaySession";
import { SawbSession } from "../screens/sawb/SawbSession";
import { enqueuePushOpened } from "../research/metrics";
import { reportAbandonedSessions } from "../research/abandonment";
import { flushOutbox } from "../research/sync";
import { latestSessionRecord } from "../db/repositories/sessionRepo";
import { SEED_BANNER_PREFIX } from "../content/pushCopy";
import { SettingsScreen } from "../screens/SettingsScreen";
import { ConsentScreen } from "../screens/ConsentScreen";
import { hasConsented } from "../services/profile";
import "../styles/app.css";

type View = "loading" | "consent" | "launcher" | "b1" | "sawb" | "sunday" | "settings";

export function App() {
  const [view, setView] = useState<View>("loading");
  const [seedBanner, setSeedBanner] = useState<string | null>(null);
  const exit = () => setView("launcher");

  useEffect(() => {
    let cancelled = false;
    void hasConsented().then(async (ok) => {
      if (!cancelled) setView(ok ? "launcher" : "consent");
      if (!ok) return;
      // M7: 푸시로 열렸으면 열람 지표 적재 + 아침이면 로컬 씨앗 배너 표시
      const params = new URLSearchParams(window.location.search);
      const pushKind = params.get("push");
      if (pushKind === "morning" || pushKind === "evening" || pushKind === "sunday") {
        void enqueuePushOpened(pushKind);
        window.history.replaceState(null, "", "/"); // 새로고침 중복 적재 방지
        if (pushKind === "morning") {
          const latest = await latestSessionRecord("B1");
          if (!cancelled && latest?.seedText) setSeedBanner(latest.seedText);
        }
      }
      await reportAbandonedSessions().catch(() => 0); // 어제 이전 미완료 세션 1회 보고
      void flushOutbox(); // 지난번에 못 보낸 지표 재시도 (오프라인·env 미설정이면 무동작)
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (view === "loading") return <div className="launcher" aria-busy="true" />;
  if (view === "consent") return <ConsentScreen onConsented={() => setView("launcher")} />;
  if (view === "b1") return <B1Session onExit={exit} />;
  if (view === "sawb") return <SawbSession onExit={exit} />;
  if (view === "sunday") return <SundaySession onExit={exit} />;
  if (view === "settings")
    return <SettingsScreen onExit={exit} onWiped={() => setView("consent")} />;

  return (
    <div className="launcher">
      <div className="frame">
        <div className="eyebrow">SEC 21일 · 연구용 MVP</div>
        <h1>오늘의 세션</h1>
        {seedBanner && (
          <p className="seed-banner" role="status">
            {SEED_BANNER_PREFIX}
            {seedBanner}
          </p>
        )}
        <p className="sub">
          모든 기록은 이 기기에만 저장됩니다. 진행 중이던 세션은 이어서 계속할 수 있어요.
        </p>
        <button className="entry" onClick={() => setView("b1")}>
          B1 · 주의는 선택적이다
          <span className="d">평일 관찰 세션 · 약 10분</span>
        </button>
        <button className="entry" onClick={() => setView("sawb")}>
          SAWB · 한 사람, 오늘의 관찰
          <span className="d">학생 웰빙 관찰 세션 · 약 10분</span>
        </button>
        <button className="entry" onClick={() => setView("sunday")}>
          일요일 · 산처럼 서서, 한 주를 돌아보기
          <span className="d">주간 회고 세션 · 약 10분</span>
        </button>
        <div className="spacer" />
        <button className="entry settings" onClick={() => setView("settings")}>
          내 정보 · 설정 (내보내기 · 전체 삭제)
        </button>
        <div className="foot">연구용 로컬 MVP · 원문 서버 전송 없음</div>
      </div>
    </div>
  );
}
