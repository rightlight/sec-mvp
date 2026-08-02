import { useCallback, useEffect, useRef, useState } from "react";
import sundayContent from "../../content/Sunday1.json";
import { TEMP_YOUTUBE_WATCH_URL, TEMP_YOUTUBE_EMBED_URL } from "../../content/mediaConfig";
import {
  SUNDAY_STEPS,
  type SundayStep,
  isSundayStep,
  sundayStepIndex,
  RECORD_SELECTION_MAX
} from "../../session-engine/sundayMachine";
import {
  createWeeklyRecord,
  getOrCreateLatestWeekly,
  latestWeeklyRecord,
  updateWeeklyRecord,
  completeWeeklyRecord
} from "../../db/repositories/weeklyRepo";
import { completedWeekdayRecords } from "../../db/repositories/sessionRepo";
import { coachMessagesFor, seedAssistantIfEmpty } from "../../db/repositories/coachRepo";
import { PROMPT_VERSION as FALLBACK_PROMPT_VERSION } from "../../modules/coach/fallbackCoach";
import { getCoachReply } from "../../modules/coach/coachService";
import { COACH_PROMPT_VERSION } from "../../../supabase/functions/coach-respond/coachPolicy";
import { coachModeSummary } from "../../db/repositories/coachRepo";
import { enqueueMetric, enqueueSessionRating } from "../../research/metrics";
import { weeklyRating, RATING_VERSION } from "../../content/ratingCopy";
import { flushOutbox } from "../../research/sync";
import type { MediaStatus, SessionRecordRow } from "../../db/database";
import "../../styles/sunday.css";

/* 프로토타입 능선 진행 표시 — 7단계로 확장(기록 선택 화면 추가 승인분) */
const STEP_NAMES = [
  "시작",
  "몸으로 돌아오기",
  "씨앗 되새김",
  "기록 선택",
  "패턴 알아차림",
  "다음 주의 씨앗",
  "완료"
];
const RIDGE_PTS: [number, number][] = [
  [0, 58],
  [60, 30],
  [110, 46],
  [170, 14],
  [230, 44],
  [290, 24],
  [400, 32]
];
const RIDGE_TOTAL = 470;

const DAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
const EMPTY_STATE = "이번 주에 완료된 평일 기록이 아직 없어요.";

function dayLabelOf(row: SessionRecordRow): string {
  const d = new Date(row.completedAt ?? row.startedAt);
  return `${DAY_NAMES[d.getDay()]}요일의 기록`;
}

export function SundaySession({ onExit }: { onExit: () => void }) {
  const [recordId, setRecordId] = useState<string | null>(null);
  const [step, setStep] = useState<SundayStep>("intro");
  const [seedReview, setSeedReview] = useState("");
  const [patternAnswer, setPatternAnswer] = useState("");
  const [intent, setIntent] = useState("");
  const [finalIntent, setFinalIntent] = useState("");
  const [mediaStatus, setMediaStatus] = useState<MediaStatus>("not_started");
  const [selected, setSelected] = useState<string[]>([]);
  const [weekRecords, setWeekRecords] = useState<SessionRecordRow[]>([]);
  const [sourceSeed, setSourceSeed] = useState("");
  const [coachText, setCoachText] = useState<string | null>(null);
  const [showEmbed, setShowEmbed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const headingRef = useRef<HTMLElement | null>(null);
  const saveTimer = useRef<number | null>(null);
  const [weeklyAnswers, setWeeklyAnswers] = useState<(number | null)[]>([null, null, null]);
  const [weeklySubmitted, setWeeklySubmitted] = useState(false);

  /* ---------- 복원 + 실제 B1 로컬 기록 조회 ---------- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // SAWB 관찰 세션은 B계열 주간 회고 목록에서 잠정 제외 (씨앗 없음 — DECISIONS_LOG 참조)
      const records = (await completedWeekdayRecords()).filter(
        (r) => !r.sessionId.startsWith("SAWB")
      );
      if (cancelled) return;
      setWeekRecords(records);
      const latestSeed = records[0]?.seedText ?? "";

      // 트랜잭션 직렬화된 get-or-create: 이중 마운트에도 주간 레코드는 하나만 생긴다
      const latest = await getOrCreateLatestWeekly(sundayContent.sessionId);
      if (cancelled) return;
      setRecordId(latest.id);
      setSeedReview(latest.seedReviewText);
      setPatternAnswer(latest.weeklyReflectionText);
      setIntent(latest.completedAt ? "" : latest.nextWeekSeedText);
      setFinalIntent(latest.nextWeekSeedText);
      setMediaStatus(latest.mediaStatus);
      setSelected(latest.selectedSessionIds);
      setSourceSeed(latest.sourceSeedText || latestSeed);
      if (!latest.sourceSeedText && latestSeed) {
        void updateWeeklyRecord(latest.id, { sourceSeedText: latestSeed });
      }
      if (!latest.completedAt && latest.currentStep === "pattern_reflection") {
        const existing = await coachMessagesFor(latest.id);
        if (existing.length === 0) {
          const first = await getCoachReply({
            kind: "sunday",
            index: 0,
            context: {
              weekSeed: latest.sourceSeedText,
              weekLogs: records
                .filter((r) => latest.selectedSessionIds.includes(r.id))
                .map((r) => r.noticeText)
                .filter(Boolean),
              seedReviewText: latest.seedReviewText
            },
            history: [],
            dedupeKey: `${latest.id}:0`
          });
          if (first)
            await seedAssistantIfEmpty(latest.id, first.text, "weekly_reflection", {
              mode: first.mode,
              modelId: first.modelId
            });
        }
      }
      const msgs = await coachMessagesFor(latest.id);
      if (cancelled) return;
      const prior = msgs.find((m) => m.role === "assistant");
      if (prior) setCoachText(prior.text);
      if (latest.completedAt) {
        setStep("done");
      } else if (isSundayStep(latest.currentStep)) {
        setStep(latest.currentStep);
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
      void updateWeeklyRecord(recordId, {
        seedReviewText: seedReview,
        weeklyReflectionText: patternAnswer,
        nextWeekSeedText: intent
      });
    }, 300);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [seedReview, patternAnswer, intent, recordId, loaded]);

  /* ---------- 패턴 화면 진입 시 폴백 코치 1회 (전환 시점에 호출) ---------- */
  const coachShownRef = useRef(false);
  useEffect(() => {
    coachShownRef.current = coachText !== null;
  }, [coachText]);

  const seedSundayReply = useCallback(
    (id: string) => {
      if (coachShownRef.current) return;
      void getCoachReply({
        kind: "sunday",
        index: 0,
        context: {
          weekSeed: sourceSeed,
          weekLogs: weekRecords
            .filter((r) => selected.includes(r.id))
            .map((r) => r.noticeText)
            .filter(Boolean),
          seedReviewText: seedReview
        },
        history: [],
        dedupeKey: `${id}:0`
      }).then(async (first) => {
        if (!first) return;
        setCoachText((t) => t || first.text);
        await seedAssistantIfEmpty(id, first.text, "weekly_reflection", {
          mode: first.mode,
          modelId: first.modelId
        }); // 멱등
      });
    },
    [sourceSeed, weekRecords, selected, seedReview]
  );

  const go = useCallback(
    (next: SundayStep) => {
      setStep(next);
      if (recordId) {
        void updateWeeklyRecord(recordId, { currentStep: next });
        if (next === "pattern_reflection") seedSundayReply(recordId);
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
      window.setTimeout(() => headingRef.current?.focus(), 0);
    },
    [recordId, seedSundayReply]
  );

  /* ---------- 미디어 ---------- */
  function setMedia(status: MediaStatus) {
    setMediaStatus(status);
    if (recordId) void updateWeeklyRecord(recordId, { mediaStatus: status });
  }
  function playVideo() {
    setShowEmbed(true);
    if (mediaStatus === "not_started") setMedia("started");
  }
  function finishYoga() {
    if (mediaStatus === "started") setMedia("completed");
    go("seed_review");
  }
  function skipYoga() {
    setMedia("skipped");
    go("seed_review");
  }

  /* ---------- 기록 선택 ---------- */
  function toggleSelect(id: string) {
    setSelected((cur) => {
      let next: string[];
      if (cur.includes(id)) next = cur.filter((x) => x !== id);
      else if (cur.length < RECORD_SELECTION_MAX) next = [...cur, id];
      else next = cur;
      if (recordId) void updateWeeklyRecord(recordId, { selectedSessionIds: next });
      return next;
    });
  }

  /* ---------- 완료 ---------- */
  async function finish() {
    const v = intent.trim();
    if (!v || !recordId) return;
    setFinalIntent(v);
    await completeWeeklyRecord(recordId, v);
    const coachSummary = await coachModeSummary(recordId);
    const latest = await latestWeeklyRecord(sundayContent.sessionId);
    void enqueueMetric({
      pseudoId: "local",
      sessionId: sundayContent.sessionId,
      sessionDate: latest?.startedAt.slice(0, 10) ?? "",
      contentVersion: sundayContent.contentVersion,
      schemaVersion: "local-v1",
      started: true,
      completed: true,
      durationSeconds: latest
        ? Math.round((Date.now() - new Date(latest.startedAt).getTime()) / 1000)
        : undefined,
      safetyNetUsed: false,
      safetyNetModalShown: false,
      coachMode: coachSummary.coachMode,
      coachTurnCount: coachSummary.coachTurnCount,
      modelId: coachSummary.modelId,
      promptVersion:
        coachSummary.coachMode === "ai" ? COACH_PROMPT_VERSION : FALLBACK_PROMPT_VERSION,
      mediaStatus,
      completedAt: new Date().toISOString()
    });
    void flushOutbox();
    go("done");
  }

  async function restart() {
    setWeeklyAnswers([null, null, null]);
    setWeeklySubmitted(false);
    const row = await createWeeklyRecord(sundayContent.sessionId);
    const records = (await completedWeekdayRecords()).filter(
      (r) => !r.sessionId.startsWith("SAWB")
    );
    const latestSeed = records[0]?.seedText ?? "";
    setRecordId(row.id);
    setSeedReview("");
    setPatternAnswer("");
    setIntent("");
    setFinalIntent("");
    setMediaStatus("not_started");
    setSelected([]);
    setCoachText(null);
    setWeekRecords(records);
    setSourceSeed(latestSeed);
    void updateWeeklyRecord(row.id, { sourceSeedText: latestSeed });
    setStep("intro");
  }

  if (!loaded) return <div className="sun-root" aria-busy="true" />;

  const n = sundayStepIndex(step);
  const [cx, cy] = RIDGE_PTS[Math.min(n, RIDGE_PTS.length - 1)];
  const selectedRecords = weekRecords.filter((r) => selected.includes(r.id));
  const seedQuote = sourceSeed ? `“내일 나는 ${sourceSeed}을(를) 보겠다.”` : EMPTY_STATE;

  return (
    <div className="sun-root">
      <div className="phone">
        <header>
          <div className="meta">
            <span>
              <b>{sundayContent.title}</b>
            </span>
            <span>약 10분</span>
          </div>
          <div className="ridgewrap" aria-hidden="true">
            <svg viewBox="0 0 400 64" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M0 58 L60 30 L110 46 L170 14 L230 44 L290 24 L345 42 L400 32 L400 64 L0 64 Z"
                fill="none"
                stroke="var(--slate)"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M0 58 L60 30 L110 46 L170 14 L230 44 L290 24 L345 42 L400 32"
                fill="none"
                stroke="var(--pine)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={RIDGE_TOTAL}
                strokeDashoffset={RIDGE_TOTAL - (RIDGE_TOTAL * n) / (SUNDAY_STEPS.length - 1)}
                style={{ transition: "stroke-dashoffset .8s ease" }}
              />
              <circle
                cx={cx}
                cy={cy - 12}
                r="6"
                fill="var(--dusk)"
                style={{ transition: "cx .8s ease, cy .8s ease" }}
              />
            </svg>
            <div className="stepname">{STEP_NAMES[n]}</div>
          </div>
        </header>

        <main>
          {/* 0. 인트로 */}
          {step === "intro" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">주간 회고 세션</div>
                <h1 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  산처럼 서서,
                  <br />한 주를 돌아봅니다
                </h1>
              </div>
              <p className="lede">
                오늘은 두 가지를 합니다. 먼저 몸으로 — 산 자세 요가로 지금 이 몸에 주의를
                내려놓습니다. 그다음 마음으로 — 이번 주 심었던 씨앗을 꺼내어 되새깁니다.
              </p>
              <div className="card seed">
                <div className="label">이번 주에 심은 씨앗</div>
                <p className="quote">{seedQuote}</p>
              </div>
              <button className="btn" onClick={() => go("mindfulness")}>
                시작하기
              </button>
              <button className="back-link" onClick={onExit}>
                ← 처음 화면으로
              </button>
            </section>
          )}

          {/* 1. 마음챙김 (임시 YouTube 링크) */}
          {step === "mindfulness" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">1 · 몸으로 돌아오기</div>
                <h2 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  산 자세 시퀀스{" "}
                  <span style={{ fontWeight: 400, color: "var(--slate)", fontSize: 14 }}>
                    약 5분
                  </span>
                </h2>
              </div>
              <p className="lede">
                잘하는 요가가 아니라, 몸을 느끼는 요가입니다. “자세를 이용해 몸 안으로 들어가는
                것” — 재생 버튼을 누르고 안내를 따라가세요. 아프면 언제든 자세에서 나옵니다.
              </p>

              <div className="player">
                <div className="posename">준비</div>
                <div className="now">
                  두 발을 엉덩이 너비로 벌리고 서세요. 준비되면 재생을 누릅니다.
                </div>
                {showEmbed && (
                  <div className="embed">
                    <iframe
                      src={TEMP_YOUTUBE_EMBED_URL}
                      title="산 자세 안내 영상"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                )}
                <div className="btnrow">
                  {!showEmbed && (
                    <button className="btn small" onClick={playVideo}>
                      ▶ 영상 재생
                    </button>
                  )}
                  <button
                    className="btn small ghost"
                    style={{ color: "#E9EEF2", borderColor: "#5C7186" }}
                    onClick={skipYoga}
                  >
                    건너뛰기
                  </button>
                </div>
              </div>
              <p className="yt">
                🎬 화면이 안 보이면:{" "}
                <a href={TEMP_YOUTUBE_WATCH_URL} target="_blank" rel="noopener noreferrer">
                  새 탭에서 열기 (YouTube)
                </a>{" "}
                <span style={{ color: "var(--slate)" }}>(임시 영상 · 확정 시 교체)</span>
              </p>
              <div className="note">
                프로토타입 안내 · 임시 안내 영상이 앱 안에서 재생됩니다. 광고 표시 여부는 영상
                설정에 따르며, 배포판에서는 확정 영상(무광고 자체 호스팅 권장)으로 교체됩니다.
              </div>

              <details>
                <summary>안내문 전체 보기 (HAND:ET 원문 번역)</summary>
                <div className="pose">
                  <b>산 자세</b>
                  <p>
                    두 발을 평행하게 엉덩이 너비로 벌리고 서세요. 무릎은 살짝 굽혀도 좋습니다.
                    발로 바닥을 눌러 주세요. 땅속 깊이 뻗은 뿌리가 있다고 상상하며, 산의 힘으로
                    서 있는 것이 가능할까요? 알아차림이 몸 전체를 채우게 해 보세요.
                  </p>
                </div>
                <div className="pose">
                  <b>몸 전체 늘이기</b>
                  <p>
                    팔을 머리 위로 들어 올려 두 손은 천장으로, 발은 바닥을 누르며 두 방향으로
                    늘입니다. 얼굴이나 배에 불필요한 긴장은 없는지 살펴보세요.
                  </p>
                </div>
                <div className="pose">
                  <b>한쪽씩 늘이기</b>
                  <p>
                    오른손을 천장으로 뻗어 오른쪽을 늘이고, 반대쪽도 같게 합니다. 잠시 서서,
                    움직였던 부위에서 무엇이 감각되는지 훑어보세요.
                  </p>
                </div>
                <div className="pose">
                  <b>옆으로 굽히기</b>
                  <p>
                    팔을 머리 위로 뻗고 왼쪽으로 넘기며 옆구리를 늘입니다. 가운데로 돌아온 뒤
                    반대쪽도 해 보세요.
                  </p>
                </div>
                <div className="pose">
                  <b>척추 회전</b>
                  <p>
                    오른쪽 어깨 너머를 바라보며 척추 윗부분에 작은 회전을 만듭니다. 무릎은 계속
                    앞을 향하게 하세요. 반대쪽도 해 봅니다.
                  </p>
                </div>
                <div className="pose">
                  <b>앞으로 굽히기</b>
                  <p>
                    턱을 가슴 쪽으로 떨어뜨리며 천천히 접어 내려갑니다. 필요한 만큼 무릎을
                    굽히세요. “나는 유연하지 않아” 같은 생각이 떠오르면, 판단 없이 그저 생각으로
                    알아차려 보세요. 머리는 가장 마지막에 올라옵니다.
                  </p>
                </div>
              </details>

              <button className="btn" onClick={finishYoga}>
                요가를 마쳤어요 →
              </button>
            </section>
          )}

          {/* 2. 씨앗 되새김 */}
          {step === "seed_review" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">2 · 씨앗 되새김</div>
                <h2 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  이번 주, 그 렌즈로 무엇이 보였나요
                </h2>
              </div>
              <div className="card seed">
                <div className="label">이번 주에 심은 씨앗</div>
                <p className="quote">{seedQuote}</p>
              </div>
              <p className="lede">
                실제로 그 렌즈로 뭔가 보인 순간이 있었다면, 한 장면을 떠올려 적어 주세요. 잘 안
                된 날이 있어도 괜찮습니다 — 그것도 알아차림입니다.
              </p>
              <textarea
                aria-label="씨앗 되새김 입력 (선택)"
                placeholder="예) 금요일 5교시, 아이들 발표가 겹쳐 소란해졌을 때…"
                value={seedReview}
                onChange={(e) => setSeedReview(e.target.value)}
              />
              <button className="btn" onClick={() => go("record_selection")}>
                적었어요 →
              </button>
            </section>
          )}

          {/* 3. 기록 선택 (실제 B1 완료 기록, 0~3개) */}
          {step === "record_selection" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">3 · 기록 선택</div>
                <h2 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  이번 주 기록을 나란히 놓아 봅니다
                </h2>
              </div>
              {weekRecords.length === 0 ? (
                <div className="card log">
                  <div className="label">이번 주 기록</div>
                  <p>{EMPTY_STATE}</p>
                </div>
              ) : (
                <>
                  <p className="lede">
                    함께 되돌아볼 기록을 최대 {RECORD_SELECTION_MAX}개까지 골라 주세요.
                  </p>
                  {weekRecords.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className="card log selectable"
                      aria-pressed={selected.includes(r.id)}
                      onClick={() => toggleSelect(r.id)}
                    >
                      <div className="label">
                        {dayLabelOf(r)} · {r.sessionId}
                      </div>
                      <p>“{r.noticeText}”</p>
                    </button>
                  ))}
                </>
              )}
              <button className="btn" onClick={() => go("pattern_reflection")}>
                다음 →
              </button>
            </section>
          )}

          {/* 4. 패턴 알아차림 */}
          {step === "pattern_reflection" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">4 · 패턴 알아차림</div>
                <h2 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  이번 주 기록을 나란히 놓아 봅니다
                </h2>
              </div>
              {selectedRecords.length === 0 ? (
                <div className="card log">
                  <div className="label">이번 주 기록</div>
                  <p>{weekRecords.length === 0 ? EMPTY_STATE : "(선택한 기록이 없습니다)"}</p>
                </div>
              ) : (
                selectedRecords.map((r) => (
                  <div className="card log" key={r.id}>
                    <div className="label">{dayLabelOf(r)}</div>
                    <p>“{r.noticeText}”</p>
                  </div>
                ))
              )}
              <div className="coach">
                <div className="who">함께 보는 코치</div>
                <p className={coachText ? "" : "loading"}>
                  {coachText ?? "이번 주 기록을 함께 읽고 있어요…"}
                </p>
              </div>
              <textarea
                aria-label="패턴 알아차림 입력 (선택)"
                placeholder="떠오르는 대로 적어 보세요. 정답은 없습니다."
                value={patternAnswer}
                onChange={(e) => setPatternAnswer(e.target.value)}
              />
              <button className="btn" onClick={() => go("next_week_seed")}>
                다음 →
              </button>
            </section>
          )}

          {/* 5. 다음 주 의도 */}
          {step === "next_week_seed" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">5 · 다음 주의 씨앗</div>
                <h2 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  한 문장이면 충분합니다
                </h2>
              </div>
              <p className="lede">
                다음 주, 교실에서 한 번 더 알아차려 보고 싶은 것을 한 문장으로 적어 주세요. 이
                문장은 다음 주 월요일 세션의 문을 여는 씨앗이 됩니다.
              </p>
              <input
                type="text"
                aria-label="다음 주의 씨앗 입력 (필수)"
                placeholder="다음 주에 나는 ___을(를) 알아차려 보고 싶다."
                value={intent}
                onChange={(e) => setIntent(e.target.value)}
              />
              <button
                className="btn"
                disabled={intent.trim().length === 0}
                onClick={() => void finish()}
              >
                한 주 닫기
              </button>
            </section>
          )}

          {/* 6. 완료 */}
          {step === "done" && (
            <section className="screen active">
              <div>
                <div className="eyebrow">세션 완료</div>
                <h2 ref={(el) => void (headingRef.current = el)} tabIndex={-1}>
                  한 주를 잘 닫았습니다
                </h2>
              </div>
              <p className="lede">
                몸으로 내려왔다가, 한 주를 되새기고, 다음 주의 씨앗을 심었습니다. 오늘 적은
                것들은 다음 주 세션에서 다시 만나게 됩니다.
              </p>
              <div className="done-list">
                <div className="card seed">
                  <div className="label">다음 주의 씨앗</div>
                  <p className="quote">
                    {finalIntent ? `“${finalIntent}”` : "(다음 주 월요일에 이어서 적을 수 있어요)"}
                  </p>
                </div>
                <div className="card">
                  <div className="label">오늘의 되새김</div>
                  <p style={{ fontSize: 14 }}>{seedReview.trim() || "(작성하지 않음)"}</p>
                </div>
              </div>
              {!weeklySubmitted ? (
                <div className="rating" role="group" aria-label="주간 되돌아보기 평가">
                  <p className="rating-q">{weeklyRating.intro}</p>
                  {weeklyRating.items.map((q, i) => (
                    <div key={i} style={{ marginBottom: 10 }}>
                      <p className="rating-item">{q}</p>
                      <div className="rating-row">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            className={
                              weeklyAnswers[i] === n ? "rating-btn on" : "rating-btn"
                            }
                            aria-pressed={weeklyAnswers[i] === n}
                            onClick={() =>
                              setWeeklyAnswers((a) => a.map((v, j) => (j === i ? n : v)))
                            }
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  <button
                    className="btn"
                    disabled={weeklyAnswers.some((v) => v === null)}
                    onClick={() => {
                      setWeeklySubmitted(true);
                      void enqueueSessionRating({
                        sessionId: sundayContent.sessionId,
                        sessionDate: new Date().toISOString().slice(0, 10),
                        ratingVersion: RATING_VERSION,
                        weeklyItems: weeklyAnswers as number[]
                      }).then(() => flushOutbox());
                    }}
                  >
                    제출
                  </button>
                  <button className="rating-skip" onClick={() => setWeeklySubmitted(true)}>
                    {weeklyRating.skip}
                  </button>
                </div>
              ) : (
                <p className="lede" role="status">
                  고맙습니다.
                </p>
              )}
              <button className="btn ghost" onClick={() => void restart()}>
                처음으로
              </button>
              <button className="back-link" onClick={onExit}>
                ← 처음 화면으로
              </button>
            </section>
          )}
        </main>
        <footer>
          연구용 MVP · 기록은 이 기기(IndexedDB)에만 저장되며 서버로 전송되지 않습니다
        </footer>
      </div>
    </div>
  );
}
