import { useCallback, useEffect, useRef, useState } from "react";
import sawbContent from "../../content/SAWB1.json";
import {
  type SawbStep,
  isSawbStep,
  sawbStepMap,
  canLeaveSawb
} from "../../session-engine/sawbMachine";
import {
  createSessionRecord,
  getOrCreateLatestSession,
  latestSessionRecord,
  updateSessionRecord,
  markSessionCompleted
} from "../../db/repositories/sessionRepo";
import {
  addCoachMessage,
  coachMessagesFor,
  seedAssistantIfEmpty
} from "../../db/repositories/coachRepo";
import { WEEKDAY_MAX_ASSISTANT_RESPONSES } from "../../modules/coach/fallbackCoach";
import { getCoachReply } from "../../modules/coach/coachService";
import { COACH_PROMPT_VERSION } from "../../../supabase/functions/coach-respond/coachPolicy";
import { PROMPT_VERSION as FALLBACK_PROMPT_VERSION } from "../../modules/coach/fallbackCoach";
import { coachModeSummary } from "../../db/repositories/coachRepo";
import { enqueueMetric, enqueueSessionRating } from "../../research/metrics";
import {
  startStepTimer,
  advanceStepTimer,
  stepSeconds,
  timeBandOf
} from "../../research/extendedMetrics";
import { dailyRating, RATING_VERSION } from "../../content/ratingCopy";
import { flushOutbox } from "../../research/sync";
import { db } from "../../db/database";
import "../../styles/sawb.css";

const DOT_ORDER = ["attune", "notice", "reframe", "reflect"] as const;
const DOT_LABELS: Record<(typeof DOT_ORDER)[number], string> = {
  attune: "정렬",
  notice: "관찰",
  reframe: "다시보기",
  reflect: "성찰"
};

type ChatMsg = { role: "assistant" | "user"; text: string };

const SESSION_ID = sawbContent.sessionId; // "SAWB1"

export function SawbSession({ onExit }: { onExit: () => void }) {
  const [recordId, setRecordId] = useState<string | null>(null);
  const [step, setStep] = useState<SawbStep>("intro");
  const [alias, setAlias] = useState("");
  const [noticeText, setNoticeText] = useState("");
  const [reframeText, setReframeText] = useState("");
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [awaiting, setAwaiting] = useState(false);
  const [dayCount, setDayCount] = useState(1);
  const [loaded, setLoaded] = useState(false);
  const headingRef = useRef<HTMLElement | null>(null);
  const saveTimer = useRef<number | null>(null);
  const stepTimer = useRef(startStepTimer("intro"));
  const [ratingDone, setRatingDone] = useState(false);

  const assistantCount = chat.filter((m) => m.role === "assistant").length;
  const aliasShown = alias.trim() || "그 아이";

  /* ---------- 복원 ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const latest = await getOrCreateLatestSession(SESSION_ID, sawbContent.contentVersion);
      if (cancelled) return;
      setRecordId(latest.id);
      setAlias(latest.studentAlias ?? "");
      setNoticeText(latest.noticeText);
      setReframeText(latest.reframeInputs[0] ?? "");
      if (!latest.completedAt && latest.currentStep === "coach") {
        const existing = await coachMessagesFor(latest.id);
        if (existing.length === 0) {
          const first = await getCoachReply({
            kind: "sawb",
            index: 0,
            context: {
              studentAlias: latest.studentAlias ?? "",
              noticeText: latest.noticeText,
              reframeText: latest.reframeInputs[0] ?? ""
            },
            history: [],
            dedupeKey: `${latest.id}:0`
          });
          if (first)
            await seedAssistantIfEmpty(latest.id, first.text, "reflect", {
              mode: first.mode,
              modelId: first.modelId
            });
        }
      }
      const msgs = await coachMessagesFor(latest.id);
      if (cancelled) return;
      setChat(msgs.map((m) => ({ role: m.role, text: m.text })));
      const completedCount = await db.sessionRecords
        .where({ sessionId: SESSION_ID })
        .filter((r) => r.completedAt !== null)
        .count();
      if (cancelled) return;
      setDayCount(Math.max(1, latest.completedAt ? completedCount : completedCount + 1));
      if (latest.completedAt) {
        setStep("done");
      } else if (isSawbStep(latest.currentStep)) {
        setStep(latest.currentStep);
      } else {
        setStep("intro");
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- 자동 저장 (debounce) ---------- */
  useEffect(() => {
    if (!loaded || !recordId) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void updateSessionRecord(recordId, {
        studentAlias: alias,
        noticeText,
        reframeInputs: reframeText ? [reframeText] : []
      });
    }, 300);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [alias, noticeText, reframeText, recordId, loaded]);

  /* ---------- 코치 진입: 첫 폴백 멱등 시드 ---------- */
  const chatLenRef = useRef(0);
  useEffect(() => {
    chatLenRef.current = chat.length;
  }, [chat]);

  const seedFirstReply = useCallback(
    (id: string) => {
      if (chatLenRef.current > 0) return;
      setAwaiting(true);
      void getCoachReply({
        kind: "sawb",
        index: 0,
        context: { studentAlias: alias, noticeText, reframeText },
        history: [],
        dedupeKey: `${id}:0`
      })
        .then((first) => {
          if (!first) return;
          setChat((c) => (c.length > 0 ? c : [{ role: "assistant", text: first.text }]));
          void seedAssistantIfEmpty(id, first.text, "reflect", {
            mode: first.mode,
            modelId: first.modelId
          });
        })
        .finally(() => setAwaiting(false));
    },
    [alias, noticeText, reframeText]
  );

  /* ---------- 화면 전환 ---------- */
  const go = useCallback(
    (next: SawbStep) => {
      advanceStepTimer(stepTimer.current, next);
      setStep(next);
      if (recordId) {
        // 전환 시점에 입력값도 함께 즉시 저장 — 디바운스 대기 중 이탈해도 유실 없음
        void updateSessionRecord(recordId, {
          currentStep: next,
          studentAlias: alias,
          noticeText,
          reframeInputs: reframeText ? [reframeText] : []
        });
        if (next === "coach") seedFirstReply(recordId);
      }
      window.scrollTo(0, 0);
      window.setTimeout(() => headingRef.current?.focus(), 0);
    },
    [recordId, seedFirstReply, alias, noticeText, reframeText]
  );

  /* ---------- 코치 ---------- */
  function sendMsg() {
    const v = chatInput.trim();
    if (!v || !recordId || awaiting) return;
    if (assistantCount >= WEEKDAY_MAX_ASSISTANT_RESPONSES) return;
    setChatInput("");
    const history = [...chat, { role: "user" as const, text: v }].map((m) => ({
      role: m.role,
      content: m.text
    }));
    setChat((c) => [...c, { role: "user", text: v }]);
    void addCoachMessage(recordId, "user", v, "reflect");
    setAwaiting(true);
    void getCoachReply({
      kind: "sawb",
      index: assistantCount,
      context: { studentAlias: alias, noticeText, reframeText },
      history,
      dedupeKey: `${recordId}:${assistantCount}`
    })
      .then((r) => {
        if (!r) return;
        setChat((c) => [...c, { role: "assistant", text: r.text }]);
        void addCoachMessage(recordId, "assistant", r.text, "reflect", {
          mode: r.mode,
          modelId: r.modelId
        });
      })
      .finally(() => setAwaiting(false));
  }

  /* ---------- 완료 ('세션 마치기' = 완료 정의) ---------- */
  async function finish() {
    if (!recordId) return;
    advanceStepTimer(stepTimer.current, "done");
    await markSessionCompleted(recordId);
    const coachSummary = await coachModeSummary(recordId);
    const latest = await latestSessionRecord(SESSION_ID);
    void enqueueMetric({
      pseudoId: "local",
      sessionId: SESSION_ID,
      sessionDate: latest?.sessionDate ?? "",
      contentVersion: sawbContent.contentVersion,
      schemaVersion: latest?.schemaVersion ?? "",
      started: true,
      completed: true,
      durationSeconds: latest
        ? Math.round((Date.now() - new Date(latest.startedAt).getTime()) / 1000)
        : undefined,
      safetyNetUsed: false,
      safetyNetModalShown: false,
      ...stepSeconds(stepTimer.current),
      noticeLength: noticeText.length,
      reframeLength: reframeText.length,
      startTimeBand: latest ? timeBandOf(new Date(latest.startedAt)) : undefined,
      coachMode: coachSummary.coachMode,
      coachTurnCount: coachSummary.coachTurnCount,
      modelId: coachSummary.modelId,
      promptVersion:
        coachSummary.coachMode === "ai" ? COACH_PROMPT_VERSION : FALLBACK_PROMPT_VERSION,
      completedAt: new Date().toISOString()
    });
    void flushOutbox();
    go("done");
  }

  /* ---------- 처음으로: 새 세션 (기존 완료 기록 보존) ---------- */
  async function restart() {
    const row = await createSessionRecord(SESSION_ID, sawbContent.contentVersion);
    setRecordId(row.id);
    setAlias("");
    setNoticeText("");
    setReframeText("");
    setChat([]);
    setRatingDone(false);
    stepTimer.current = startStepTimer("intro");
    setDayCount((n) => n + 1);
    setStep("intro");
  }

  if (!loaded) return <div className="sawb-root" aria-busy="true" />;

  const curDot = sawbStepMap[step];
  const c = sawbContent;

  return (
    <div className="sawb-root">
      <div className="phone">
        <header>
          <div className="mark">
            한 사람<small>오늘의 관찰</small>
          </div>
          <div className="steps">
            {DOT_ORDER.map((s) => {
              const i = DOT_ORDER.indexOf(s);
              const cur = curDot ? DOT_ORDER.indexOf(curDot) : -1;
              const cls = i === cur ? "st on" : i < cur || step === "done" ? "st done" : "st";
              return (
                <div key={s} className={cls}>
                  <div className="bar" />
                  <div className="lbl">{DOT_LABELS[s]}</div>
                </div>
              );
            })}
          </div>
        </header>

        <main>
          {step === "intro" && (
            <section className="screen">
              <div className="kicker">{c.intro.kicker}</div>
              <h1 tabIndex={-1} ref={(el) => void (headingRef.current = el)}>
                {c.intro.title}
              </h1>
              <p className="lead">{c.intro.lead}</p>
              <label className="fld" htmlFor="sawb-alias" style={{ marginTop: 18 }}>
                {c.intro.aliasLabel}
              </label>
              <input
                id="sawb-alias"
                type="text"
                maxLength={20}
                autoComplete="off"
                placeholder={c.intro.aliasPlaceholder}
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
              />
              <p className="hint">{c.intro.hint}</p>
              <button
                className="btn"
                disabled={!canLeaveSawb("intro", { step, studentAlias: alias, noticeText, reframeText })}
                onClick={() => go("attune")}
              >
                {c.intro.cta}
              </button>
              <button className="btn ghost" onClick={onExit}>
                홈으로
              </button>
            </section>
          )}

          {step === "attune" && (
            <section className="screen">
              <div className="kicker">{c.attune.kicker}</div>
              <h1 className="sm" tabIndex={-1} ref={(el) => void (headingRef.current = el)}>
                {c.attune.title}
              </h1>
              <div className="breath-wrap">
                <div className="breath" aria-hidden="true">
                  숨
                </div>
                <div className="breath-cap">{c.attune.caption}</div>
              </div>
              <p className="hint center">
                {c.attune.hintPrefix}
                <b>{aliasShown}</b>
                {c.attune.hintSuffix}
              </p>
              <button className="btn" onClick={() => go("notice")}>
                {c.attune.cta}
              </button>
            </section>
          )}

          {step === "notice" && (
            <section className="screen">
              <div className="kicker">{c.notice.kicker}</div>
              <h1 className="sm" tabIndex={-1} ref={(el) => void (headingRef.current = el)}>
                {c.notice.titlePrefix}
                {aliasShown}
                {c.notice.titleSuffix}
              </h1>
              <p className="lead">{c.notice.lead}</p>
              <p className="hint">{c.notice.hint}</p>
              <textarea
                aria-label="오늘의 관찰 입력"
                placeholder={c.notice.placeholder}
                value={noticeText}
                onChange={(e) => setNoticeText(e.target.value)}
              />
              <button
                className="btn"
                disabled={!canLeaveSawb("notice", { step, studentAlias: alias, noticeText, reframeText })}
                onClick={() => go("reframe")}
              >
                {c.notice.cta}
              </button>
            </section>
          )}

          {step === "reframe" && (
            <section className="screen">
              <div className="kicker">{c.reframe.kicker}</div>
              <h1 className="sm" tabIndex={-1} ref={(el) => void (headingRef.current = el)}>
                {c.reframe.title}
              </h1>
              <div className="concept">
                <div className="ct">{c.reframe.card.title}</div>
                <div className="cb">{c.reframe.card.body}</div>
              </div>
              <div className="echo">
                <span>{c.reframe.echoLabel}</span>
                {noticeText || "…"}
              </div>
              <label className="fld" htmlFor="sawb-reframe">
                {c.reframe.prompt}
              </label>
              <textarea
                id="sawb-reframe"
                placeholder={c.reframe.placeholder}
                value={reframeText}
                onChange={(e) => setReframeText(e.target.value)}
              />
              <div className="guard">{c.reframe.guard}</div>
              <button
                className="btn"
                disabled={!canLeaveSawb("reframe", { step, studentAlias: alias, noticeText, reframeText })}
                onClick={() => go("coach")}
              >
                {c.reframe.cta}
              </button>
            </section>
          )}

          {step === "coach" && (
            <section className="screen">
              <div className="kicker">{c.reflect.kicker}</div>
              <h1 className="sm" tabIndex={-1} ref={(el) => void (headingRef.current = el)}>
                {c.reflect.title}
              </h1>
              <div className="chat" aria-live="polite">
                {chat.map((m, i) => (
                  <div key={i} className={m.role === "assistant" ? "msg coach" : "msg me"}>
                    {m.text}
                  </div>
                ))}
                {awaiting && (
                  <div className="msg coach" aria-label="코치가 생각 중">
                    · · ·
                  </div>
                )}
              </div>
              {assistantCount < WEEKDAY_MAX_ASSISTANT_RESPONSES ? (
                <div className="composer">
                  <textarea
                    aria-label="코치에게 답하기"
                    rows={1}
                    placeholder={c.reflect.composerPlaceholder}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        sendMsg();
                      }
                    }}
                  />
                  <button
                    className="send"
                    aria-label="보내기"
                    disabled={!chatInput.trim() || awaiting}
                    onClick={sendMsg}
                  >
                    ↑
                  </button>
                </div>
              ) : (
                <p className="hint center">오늘의 대화는 여기까지예요.</p>
              )}
              <button className="btn ghost" onClick={() => void finish()}>
                {c.reflect.finishCta}
              </button>
            </section>
          )}

          {step === "done" && (
            <section className="screen">
              <div className="done-wrap">
                <div className="badge">
                  <div className="num">{dayCount}</div>
                  <div className="day">DAY</div>
                </div>
                <p className="cheer" tabIndex={-1} ref={(el) => void (headingRef.current = el)}>
                  {c.done.cheer}
                </p>
                <p className="lead">{c.done.lead}</p>
                {!ratingDone ? (
                  <div className="rating" role="group" aria-label={dailyRating.question}>
                    <p className="rating-q">{dailyRating.question}</p>
                    <div className="rating-row">
                      <span className="rating-cap">{dailyRating.low}</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          className="rating-btn"
                          onClick={() => {
                            setRatingDone(true);
                            void enqueueSessionRating({
                              sessionId: SESSION_ID,
                              sessionDate: new Date().toISOString().slice(0, 10),
                              ratingVersion: RATING_VERSION,
                              rating: n
                            }).then(() => flushOutbox());
                          }}
                        >
                          {n}
                        </button>
                      ))}
                      <span className="rating-cap">{dailyRating.high}</span>
                    </div>
                    <button className="rating-skip" onClick={() => setRatingDone(true)}>
                      {dailyRating.skip}
                    </button>
                  </div>
                ) : (
                  <p className="hint center" role="status">
                    고맙습니다.
                  </p>
                )}
                <button className="btn" onClick={onExit}>
                  홈으로
                </button>
                <button className="btn ghost" onClick={() => void restart()}>
                  새 관찰 시작하기
                </button>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
