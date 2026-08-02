import { useCallback, useEffect, useRef, useState } from "react";
import b1Content from "../../content/B1.json";
import {
  type WeekdayStep,
  isWeekdayStep,
  stepMap,
  canLeave
} from "../../session-engine/weekdayMachine";
import {
  createSessionRecord,
  getOrCreateLatestSession,
  latestSessionRecord,
  updateSessionRecord,
  completeSessionRecord
} from "../../db/repositories/sessionRepo";
import {
  addCoachMessage,
  coachMessagesFor,
  seedAssistantIfEmpty
} from "../../db/repositories/coachRepo";
import { WEEKDAY_MAX_ASSISTANT_RESPONSES } from "../../modules/coach/fallbackCoach";
import { PROMPT_VERSION as FALLBACK_PROMPT_VERSION } from "../../modules/coach/fallbackCoach";
import { getCoachReply } from "../../modules/coach/coachService";
import { COACH_PROMPT_VERSION } from "../../../supabase/functions/coach-respond/coachPolicy";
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
import { BreathOrb } from "../../modules/attune/BreathOrb";
import { Torch } from "../../modules/interactions/Torch";
import type { AttuneStatus } from "../../db/database";
import "../../styles/b1.css";

const DOT_ORDER = ["attune", "notice", "reframe", "reflect"] as const;

type ChatMsg = { role: "assistant" | "user"; text: string };

function todayHeader(): string {
  const d = new Date();
  const days = ["일", "월", "화", "수", "목", "금", "토"];
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`;
}

export function B1Session({ onExit }: { onExit: () => void }) {
  const [recordId, setRecordId] = useState<string | null>(null);
  const [step, setStep] = useState<WeekdayStep>("home");
  const [noticeText, setNoticeText] = useState("");
  const [applyText, setApplyText] = useState("");
  const [seedInput, setSeedInput] = useState("");
  const [seedFinal, setSeedFinal] = useState("");
  const [safetyUsed, setSafetyUsed] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [attuneStatus, setAttuneStatus] = useState<AttuneStatus | null>(null);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [awaiting, setAwaiting] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const breathingRef = useRef(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const modalOpenerRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLElement | null>(null);
  const saveTimer = useRef<number | null>(null);
  const stepTimer = useRef(startStepTimer("home"));
  const [ratingDone, setRatingDone] = useState(false);

  const assistantCount = chat.filter((m) => m.role === "assistant").length;

  /* ---------- 복원 ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // 트랜잭션 직렬화된 get-or-create: 이중 마운트에도 레코드는 하나만 생긴다
      const latest = await getOrCreateLatestSession("B1", b1Content.contentVersion);
      if (cancelled) return;
      setRecordId(latest.id);
      setNoticeText(latest.noticeText);
      setApplyText(latest.reframeInputs[0] ?? "");
      setSafetyUsed(latest.safetyNetUsed);
      setAttuneStatus(latest.attuneStatus);
      setSeedFinal(latest.seedText);
      setSeedInput(latest.completedAt ? "" : latest.seedText);
      if (!latest.completedAt && latest.currentStep === "coach") {
        // 코치 단계로 복원: 메시지가 없으면 AI 시도 → 폴백 (멱등 시드)
        const existing = await coachMessagesFor(latest.id);
        if (existing.length === 0) {
          const first = await getCoachReply({
            kind: "weekday",
            index: 0,
            context: {
              noticeText: latest.noticeText,
              reframeText: latest.reframeInputs[0] ?? "",
              bridgeQuestion: b1Content.reflect.bridgeQuestion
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
      if (latest.completedAt) {
        setStep("done");
      } else if (isWeekdayStep(latest.currentStep)) {
        setStep(latest.currentStep);
      } else {
        setStep("home");
      }
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---------- 자동 저장 (입력 debounce) ---------- */
  useEffect(() => {
    if (!loaded || !recordId) return;
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void updateSessionRecord(recordId, {
        noticeText,
        reframeInputs: applyText ? [applyText] : [],
        seedText: seedInput
      });
    }, 300);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [noticeText, applyText, seedInput, recordId, loaded]);

  /* ---------- 코치 진입: 첫 폴백 (전환 시점에 호출) ---------- */
  const chatLenRef = useRef(0);
  useEffect(() => {
    chatLenRef.current = chat.length;
  }, [chat]);

  const seedFirstReply = useCallback(
    (id: string) => {
      if (chatLenRef.current > 0) return;
      setAwaiting(true);
      void getCoachReply({
        kind: "weekday",
        index: 0,
        context: {
          noticeText,
          reframeText: applyText,
          bridgeQuestion: b1Content.reflect.bridgeQuestion
        },
        history: [],
        dedupeKey: `${id}:0`
      })
        .then((first) => {
          if (!first) return;
          setChat((c) => (c.length > 0 ? c : [{ role: "assistant", text: first.text }]));
          void seedAssistantIfEmpty(id, first.text, "reflect", {
            mode: first.mode,
            modelId: first.modelId
          }); // 멱등 — 이중 클릭에도 1회만 저장
        })
        .finally(() => setAwaiting(false));
    },
    [noticeText, applyText]
  );

  /* ---------- 화면 전환 (단계 즉시 저장 + 포커스 이동) ---------- */
  const go = useCallback(
    (next: WeekdayStep) => {
      advanceStepTimer(stepTimer.current, next);
      setStep(next);
      if (recordId) {
        void updateSessionRecord(recordId, { currentStep: next });
        if (next === "coach") seedFirstReply(recordId);
      }
      window.scrollTo(0, 0);
      window.setTimeout(() => headingRef.current?.focus(), 0);
    },
    [recordId, seedFirstReply]
  );

  /* ---------- 안전망 모달 ---------- */
  function openSafety(e: React.MouseEvent<HTMLButtonElement>) {
    modalOpenerRef.current = e.currentTarget;
    setModalOpen(true);
    if (recordId) void updateSessionRecord(recordId, { safetyNetModalShown: true });
  }
  function closeSafety(usePractice: boolean) {
    setModalOpen(false);
    modalOpenerRef.current?.focus();
    if (usePractice) {
      setSafetyUsed(true);
      if (recordId) void updateSessionRecord(recordId, { safetyNetUsed: true });
    }
  }
  useEffect(() => {
    if (!modalOpen) return;
    const first = modalRef.current?.querySelector<HTMLButtonElement>("button");
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSafety(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalOpen]);

  /* ---------- attune ---------- */
  function skipAttune() {
    const status: AttuneStatus = breathingRef.current ? "interrupted" : "skipped";
    setAttuneStatus(status);
    if (recordId) void updateSessionRecord(recordId, { attuneStatus: status });
    go("notice");
  }
  function completeAttune() {
    setAttuneStatus("completed");
    if (recordId) void updateSessionRecord(recordId, { attuneStatus: "completed" });
    go("notice");
  }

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
      kind: "weekday",
      index: assistantCount,
      context: {
        noticeText,
        reframeText: applyText,
        bridgeQuestion: b1Content.reflect.bridgeQuestion
      },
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

  /* ---------- 완료 ---------- */
  async function finish() {
    const seed = seedInput.trim();
    if (!seed || !recordId) return;
    setSeedFinal(seed);
    advanceStepTimer(stepTimer.current, "done");
    await completeSessionRecord(recordId, seed);
    const coachSummary = await coachModeSummary(recordId);
    const latest = await latestSessionRecord("B1");
    void enqueueMetric({
      pseudoId: "local",
      sessionId: "B1",
      sessionDate: latest?.sessionDate ?? "",
      contentVersion: b1Content.contentVersion,
      schemaVersion: latest?.schemaVersion ?? "",
      started: true,
      completed: true,
      durationSeconds: latest
        ? Math.round((Date.now() - new Date(latest.startedAt).getTime()) / 1000)
        : undefined,
      safetyNetUsed: safetyUsed,
      safetyNetModalShown: latest?.safetyNetModalShown ?? false,
      attuneStatus: attuneStatus ?? undefined,
      ...stepSeconds(stepTimer.current),
      noticeLength: noticeText.length,
      reframeLength: applyText.length,
      seedLength: seed.length,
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

  /* ---------- 처음으로: 새 세션 시작 (기존 완료 기록 보존) ---------- */
  async function restart() {
    setRatingDone(false);
    stepTimer.current = startStepTimer("home");
    const row = await createSessionRecord("B1", b1Content.contentVersion);
    setRecordId(row.id);
    setNoticeText("");
    setApplyText("");
    setSeedInput("");
    setSeedFinal("");
    setSafetyUsed(false);
    setAttuneStatus(null);
    setChat([]);
    setStep("home");
  }

  if (!loaded) return <div className="b1-root" aria-busy="true" />;

  const curDot = stepMap[step];
  const doneAll = step === "done";

  return (
    <div className="b1-root">
      <div className="app">
        <header>
          <div className="session-tag">
            <b>B1</b> · {todayHeader()}
          </div>
          <div className="steps">
            {DOT_ORDER.map((s) => {
              const i = DOT_ORDER.indexOf(s);
              const c = curDot ? DOT_ORDER.indexOf(curDot) : -1;
              const cls =
                doneAll || (c >= 0 && i < c) ? "done" : c >= 0 && i === c ? "on" : "";
              return <div key={s} className={`step-dot ${cls}`.trim()} />;
            })}
          </div>
        </header>

        {/* ============ HOME (S0 앱 내 씨앗) ============ */}
        {step === "home" && (
          <section className="screen active">
            <div className="eyebrow">오늘의 렌즈 ①</div>
            <h1 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
              주의는
              <br />
              선택적이다 <span style={{ fontSize: 22 }}>🔦</span>
            </h1>
            <div className="seed-banner">
              <div className="k">🌱 어제의 씨앗</div>
              <div className="v">"{b1Content.defaultSeed}"</div>
            </div>
            <p className="sub">
              오늘도 10분이면 충분해요. 짧은 정렬로 시작하고, 오늘 교실의 한 장면을 함께
              들여다봐요.
            </p>
            <div className="spacer" />
            <button className="btn btn-beam" onClick={() => go("attune")}>
              세션 시작하기
            </button>
            <button className="back-link" onClick={onExit}>
              ← 처음 화면으로
            </button>
          </section>
        )}

        {/* ============ ATTUNE ============ */}
        {step === "attune" && (
          <section className="screen active">
            <div className="eyebrow" ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
              정렬 · 약 2분
            </div>
            <BreathOrb
              onComplete={completeAttune}
              onBreathingChange={(b) => void (breathingRef.current = b)}
            />
            <button className="btn btn-ghost" onClick={skipAttune}>
              오늘은 건너뛸게요
            </button>
          </section>
        )}

        {/* ============ NOTICE ============ */}
        {step === "notice" && (
          <section className="screen active">
            <div className="eyebrow">관찰 · 약 4분</div>
            <h1
              style={{ fontSize: 21 }}
              ref={(el) => void (headingRef.current = el)}
              tabIndex={-1}
            >
              오늘 교실에서의
              <br />한 순간을 떠올려 보세요
            </h1>
            <p className="lead" style={{ fontSize: 14 }}>
              수업 중이든, 쉬는 시간이든 좋습니다. 한 학생(또는 몇 명)이 무언가 하고 있던 장면
              하나면 됩니다. <b style={{ color: "#F2E7C9" }}>실제로 보이고 들린 것만</b>{" "}
              적어주세요 — 표정, 자세, 시선, 목소리, 손의 움직임 같은 것들요.
            </p>

            <div className={`practice-chip${safetyUsed ? " show" : ""}`}>
              <span className="k">연습 장면</span>
              "{b1Content.notice.fallbackScene}"
              <div style={{ marginTop: 6, color: "#B9AD8C", fontSize: 12 }}>
                이 장면을 관찰했다고 생각하고, 보인 것을 정리해 적어보세요.
              </div>
            </div>

            <textarea
              aria-label="오늘의 관찰 입력"
              placeholder={`예: "4교시 후반, ○○이가 턱을 괴고 창밖을 봤다. 연필은 책상 위에 놓여 있었다."`}
              value={noticeText}
              onChange={(e) => setNoticeText(e.target.value)}
            />
            <p className="field-note">
              * 학생 이름은 <b>별칭이나 이니셜</b>로 적어주세요 (예: 별이, J)
            </p>

            <details className="rules">
              <summary>✋ 두 가지만 빼고 적어요</summary>
              <div className="body">
                · <b>감정 단어</b>(지루해했다, 화났다) — 그건 '보인 것'이 아니라 '읽은 것'이에요
                <br />· <b>원인</b>(집에 일이 있어서…) — 아직 몰라요
                <br />
                그리고 학생 이름 대신 별칭이나 이니셜로 적어주세요.
              </div>
            </details>

            <button className="safety" onClick={openSafety}>
              오늘은 교실 관찰이 어려웠어요
            </button>
            <div className="spacer" />
            <button
              className="btn btn-beam"
              disabled={!canLeave("notice", { step, noticeText, applyText, seedText: seedInput })}
              onClick={() => go("reframe")}
            >
              렌즈 꺼내기 🔦
            </button>
          </section>
        )}

        {/* ============ REFRAME ============ */}
        {step === "reframe" && (
          <section className="screen active">
            <div className="eyebrow" ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
              렌즈 · 약 2분
            </div>
            <div className="lens-card">
              <div className="num">오늘의 렌즈 ①</div>
              <h2>🔦 주의는 선택적이다</h2>
              <p>
                오늘 교실에서는 수백 개의 장면이 지나갔어요. 그중 선생님은 방금 딱 하나를
                적으셨죠. 그 하나는 어떻게 선택됐을까요?
              </p>
              <p>
                주의는 카메라가 아니라 <em>손전등</em>입니다. 한 곳을 비추면, 나머지는 어둠에
                남아요.
              </p>
              <Torch />
              <p style={{ marginTop: 14 }}>
                무엇이 눈에 들어오는가 자체가 오래된 습관의 결과입니다.
              </p>
            </div>
            <div className="spacer" style={{ minHeight: 18 }} />
            <button className="btn btn-beam" onClick={() => go("apply")}>
              내 장면에 비춰보기
            </button>
          </section>
        )}

        {/* ============ APPLY (S6) ============ */}
        {step === "apply" && (
          <section className="screen active">
            <div className="eyebrow">렌즈 · 적용</div>
            <h1
              style={{ fontSize: 20 }}
              ref={(el) => void (headingRef.current = el)}
              tabIndex={-1}
            >
              같은 시각,
              <br />내 손전등 밖에 있던 것은?
            </h1>
            <p className="lead" style={{ fontSize: 14 }}>
              방금 그 장면이 벌어지던 같은 시각, 교실 어딘가에서 일어나고 있었지만{" "}
              <b style={{ color: "#F2E7C9" }}>내가 보지 않은 것</b> — 하나만 떠올려 적어보세요.
            </p>
            <textarea
              aria-label="손전등 밖에 있던 것 입력"
              style={{ minHeight: 100 }}
              placeholder="예: 뒷줄에서 조용히 책을 정리하던 아이 / 기억나지 않는다"
              value={applyText}
              onChange={(e) => setApplyText(e.target.value)}
            />
            <p className="tiny-note">
              지금 기억이 안 나도 괜찮아요. "기억나지 않는다"는 것 자체가 오늘의 발견입니다.
            </p>
            <div className="spacer" />
            <button
              className="btn btn-beam"
              disabled={!canLeave("apply", { step, noticeText, applyText, seedText: seedInput })}
              onClick={() => go("coach")}
            >
              코치와 이야기하기
            </button>
          </section>
        )}

        {/* ============ COACH (S7+S9) ============ */}
        {step === "coach" && (
          <section className="screen active">
            <div className="eyebrow" ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
              성찰 · 약 2분
            </div>
            <div className="chat" aria-live="polite">
              {awaiting && chat.length === 0 && (
                <div className="msg coach" aria-label="코치가 생각 중">
                  · · ·
                </div>
              )}
              {chat.map((m, i) => (
                <div key={i} className={`msg ${m.role === "user" ? "me" : "coach"}`}>
                  {m.text}
                </div>
              ))}
              {awaiting && chat.length > 0 && (
                <div className="msg coach" aria-label="코치가 생각 중">
                  · · ·
                </div>
              )}
            </div>
            <div className={`seed-cta${assistantCount >= 2 ? " show" : ""}`}>
              <button className="btn btn-quiet" onClick={() => go("seed")}>
                🌱 내일의 씨앗 심으러 가기
              </button>
            </div>
            <div className="chat-input">
              <input
                type="text"
                aria-label="코치에게 보낼 메시지"
                placeholder="편하게 적어주세요"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") sendMsg();
                }}
                disabled={assistantCount >= WEEKDAY_MAX_ASSISTANT_RESPONSES}
              />
              <button
                onClick={sendMsg}
                disabled={awaiting || assistantCount >= WEEKDAY_MAX_ASSISTANT_RESPONSES}
              >
                보내기
              </button>
            </div>
            {assistantCount < 2 && (
              <button className="btn btn-ghost" onClick={() => go("seed")}>
                바로 씨앗 심으러 가기
              </button>
            )}
          </section>
        )}

        {/* ============ SEED ============ */}
        {step === "seed" && (
          <section className="screen active">
            <div className="eyebrow">🌱 내일의 씨앗</div>
            <h1
              style={{ fontSize: 21 }}
              ref={(el) => void (headingRef.current = el)}
              tabIndex={-1}
            >
              한 문장이면 충분해요
            </h1>
            <p className="sub">내일 아침, 이 문장이 선생님을 다시 찾아갑니다.</p>
            <div className="seed-line">
              <span>내일 나는</span>
              <input
                type="text"
                aria-label="내일의 씨앗 입력"
                placeholder="        "
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
              />
              <span>을(를) 보겠다.</span>
            </div>
            <p className="tiny-note">
              ✋ 씨앗에는 학생 이름·이니셜 대신 "그 학생", "우리 반" 처럼 적어주세요. 알림으로
              다시 전달되는 문장이에요.
            </p>
            <div className="spacer" />
            <button
              className="btn btn-beam"
              disabled={seedInput.trim().length === 0}
              onClick={() => void finish()}
            >
              씨앗 심기
            </button>
          </section>
        )}

        {/* ============ DONE ============ */}
        {step === "done" && (
          <section className="screen active">
            <div className="done-wrap">
              <div className="done-orb">🌱</div>
              <h1
                style={{ fontSize: 22, textAlign: "center" }}
                ref={(el) => void (headingRef.current = el)}
                tabIndex={-1}
              >
                오늘의 씨앗을
                <br />
                심었습니다
              </h1>
              <div className="done-seed">"내일 나는 {seedFinal}을(를) 보겠다."</div>
              <p className="sub" style={{ textAlign: "center" }}>
                내일 아침, 교실 문 앞에서 다시 만나요.
                <br />
                B1 세션 완료 · 소요 약 10분
              </p>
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
                            sessionId: "B1",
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
                <p className="sub" style={{ textAlign: "center" }} role="status">
                  고맙습니다.
                </p>
              )}
            </div>
            <button className="btn btn-quiet" onClick={() => void restart()}>
              처음으로
            </button>
            <button className="back-link" onClick={onExit}>
              ← 처음 화면으로
            </button>
          </section>
        )}

        {/* ============ SAFETY MODAL ============ */}
        {modalOpen && (
          <div className="modal-veil show">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="safety-title"
              ref={modalRef}
            >
              <h3 id="safety-title">잠깐, 다시 한번 떠올려볼까요?</h3>
              <p>
                행사일이거나 관찰 기회가 없던 날을 위한 연습 장면이에요. 오늘 지나친 몇 초짜리
                순간도 없었을까요? 복도에서, 급식실에서라도요.
              </p>
              <button className="btn btn-beam" onClick={() => closeSafety(false)}>
                다시 떠올려볼게요
              </button>
              <button className="btn btn-ghost" onClick={() => closeSafety(true)}>
                그래도 연습 장면으로 할게요
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
