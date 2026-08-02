import { useEffect, useRef, useState } from "react";
import { wipeAllLocalData } from "../services/wipe";
import { withdrawFromServer } from "../research/sync";
import { getProfile, updateProfile } from "../services/profile";
import { enablePush, disablePush, syncPushTimes, pushConfigured } from "../services/push";
import {
  MORNING_OPTIONS,
  EVENING_OPTIONS,
  DEFAULT_MORNING,
  DEFAULT_EVENING,
  isMorningOption,
  isEveningOption
} from "../../supabase/functions/send-push/pushPolicy";
import { buildResearchExport, buildPersonalExport, downloadJson } from "../services/export";

/**
 * 내 정보·설정 — 데이터 내보내기와 로컬 전체 삭제(연구 참여 철회의 로컬 절차).
 * 문구는 IRB 승인본에 맞게 교체 가능해야 하므로 아래 상수로 분리한다.
 */
export const WITHDRAWAL_NOTE =
  "전체 삭제를 실행하면 이 기기에 저장된 모든 기록(관찰, 씨앗, 회고, 코치 대화, 진행 상태)과 동의 기록·가명 ID가 즉시 삭제되며 복원할 수 없습니다. 연구 참여 철회의 서버 절차는 이후 버전에서 제공됩니다.";

export function SettingsScreen({
  onExit,
  onWiped
}: {
  onExit: () => void;
  onWiped?: () => void;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [wiped, setWiped] = useState(false);
  const [pseudoId, setPseudoId] = useState<string | null>(null);
  const [consentedAt, setConsentedAt] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<string | null>(null);
  const [notifOn, setNotifOn] = useState(false);
  const [morning, setMorning] = useState<string>(DEFAULT_MORNING);
  const [evening, setEvening] = useState<string>(DEFAULT_EVENING);
  const [notifMsg, setNotifMsg] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void getProfile().then((p) => {
      setPseudoId(p?.pseudoId ?? null);
      setConsentedAt(p?.consentedAt ?? null);
      setNotifOn(Boolean(p?.notificationEnabled));
      setMorning(p?.morningTime ?? DEFAULT_MORNING);
      setEvening(p?.eveningTime ?? DEFAULT_EVENING);
    });
  }, []);

  async function toggleNotif() {
    setNotifMsg(null);
    if (notifOn) {
      await disablePush();
      setNotifOn(false);
      setNotifMsg("알림을 껐습니다.");
      return;
    }
    if (!pushConfigured()) {
      setNotifMsg("이 버전(로컬 전용 모드)에서는 알림 서버가 연결되어 있지 않습니다.");
      return;
    }
    const ok = await enablePush();
    setNotifOn(ok);
    setNotifMsg(
      ok
        ? "알림을 켰습니다. 잠금화면에는 고정 안내 문구만 표시됩니다."
        : "알림 권한이 허용되지 않았거나 등록에 실패했습니다. 브라우저 설정을 확인해 주세요."
    );
  }

  async function changeTime(kind: "morning" | "evening", value: string) {
    if (kind === "morning" && isMorningOption(value)) {
      setMorning(value);
      await updateProfile({ morningTime: value });
    }
    if (kind === "evening" && isEveningOption(value)) {
      setEvening(value);
      await updateProfile({ eveningTime: value });
    }
    await syncPushTimes();
  }

  useEffect(() => {
    if (!confirmOpen) return;
    modalRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setConfirmOpen(false);
        openerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  const [serverWipeFailed, setServerWipeFailed] = useState(false);

  async function doWipe() {
    // 철회의 서버 절차 먼저 (로컬 전용 모드면 즉시 성공 처리)
    const serverOk = await withdrawFromServer().catch(() => false);
    setServerWipeFailed(!serverOk);
    await wipeAllLocalData();
    setConfirmOpen(false);
    setWiped(true);
  }

  async function exportResearch() {
    const data = await buildResearchExport();
    downloadJson(data, `sec-research-${pseudoId ?? "unknown"}.json`);
    setExportMsg(
      "연구 제출용 파일을 내려받았습니다. 이 파일에는 작성하신 글이 포함되지 않습니다. 안내받은 방법으로 연구자에게 전달해 주세요."
    );
  }

  async function exportPersonal() {
    const data = await buildPersonalExport();
    downloadJson(data, `sec-personal-copy.json`);
    setExportMsg(
      "본인 보관용 전체 기록을 내려받았습니다. 작성하신 글이 그대로 담겨 있으니 직접 보관하시고, 연구자에게 보내는 파일이 아닙니다."
    );
  }

  const shortId = pseudoId ? `${pseudoId.slice(0, 8)}…` : "동의 후 생성됩니다";

  return (
    <div className="launcher settings">
      <div className="frame">
        <div className="eyebrow">내 정보 · 설정</div>
        <h1>데이터와 참여 관리</h1>
        <p className="sub">
          모든 자유서술(관찰·씨앗·회고·코치 대화)은 이 기기의 IndexedDB에만 암호화되어
          저장됩니다. 이 버전에서는 어떤 내용도 서버로 자동 전송되지 않습니다.
        </p>

        <div className="card-note">
          가명 ID: <b style={{ color: "#DCE2F2" }}>{shortId}</b>
          {consentedAt && (
            <>
              <br />
              동의 일시: {new Date(consentedAt).toLocaleString("ko-KR")}
            </>
          )}
        </div>

        {wiped ? (
          <div className="card-note" role="status">
            로컬 데이터가 모두 삭제되었습니다. 새로고침해도 기록은 복원되지 않습니다.
            {serverWipeFailed &&
              " (서버 지표 삭제는 연결 문제로 확인하지 못했습니다. 연구자에게 가명 ID 삭제를 요청해 주세요.)"}
            {onWiped && (
              <>
                <br />
                <button
                  className="btn-quiet"
                  style={{ marginTop: 10 }}
                  onClick={onWiped}
                >
                  처음 화면으로
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="card-note" aria-label="알림 설정">
              <b style={{ color: "#DCE2F2" }}>세션 알림</b>
              <br />
              평일 아침(씨앗)·저녁(세션), 일요일(회고) 하루 최대 1회씩 보내드립니다.
              잠금화면에는 고정 안내 문구만 표시되고, 작성하신 글은 알림에 실리지 않습니다.
              <br />
              <button
                className="btn-quiet"
                style={{ marginTop: 10 }}
                onClick={() => void toggleNotif()}
              >
                {notifOn ? "알림 끄기" : "알림 켜기"}
              </button>
              <div style={{ marginTop: 10, display: "flex", gap: 12, flexWrap: "wrap" }}>
                <label>
                  아침{" "}
                  <select
                    aria-label="아침 알림 시각"
                    value={morning}
                    onChange={(e) => void changeTime("morning", e.target.value)}
                  >
                    {MORNING_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  저녁{" "}
                  <select
                    aria-label="저녁 알림 시각"
                    value={evening}
                    onChange={(e) => void changeTime("evening", e.target.value)}
                  >
                    {EVENING_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {notifMsg && (
                <div role="status" style={{ marginTop: 8 }}>
                  {notifMsg}
                </div>
              )}
            </div>
            <button className="entry" onClick={() => void exportResearch()}>
              연구 제출용 지표 내보내기
              <span className="d">
                가명 ID + 구조화 지표만 담긴 파일. 작성하신 글은 포함되지 않습니다.
              </span>
            </button>
            <button className="entry" onClick={() => void exportPersonal()}>
              내 기록 전체 내보내기 (본인 보관용)
              <span className="d">
                작성하신 글을 포함한 전체 기록. 연구자 제출용이 아닙니다.
              </span>
            </button>
            {exportMsg && (
              <div className="card-note" role="status">
                {exportMsg}
              </div>
            )}
            <div className="card-note">{WITHDRAWAL_NOTE}</div>
            <button
              ref={openerRef}
              className="danger"
              onClick={() => setConfirmOpen(true)}
            >
              로컬 데이터 전체 삭제
            </button>
          </>
        )}

        <div className="spacer" />
        {!wiped && (
          <button className="entry settings" onClick={onExit}>
            ← 처음 화면으로
          </button>
        )}

        {confirmOpen && (
          <div className="modal-veil">
            <div
              className="modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="wipe-title"
              ref={modalRef}
            >
              <h3 id="wipe-title">정말 모두 삭제할까요?</h3>
              <p>{WITHDRAWAL_NOTE}</p>
              <div className="row">
                <button className="danger" onClick={() => void doWipe()}>
                  네, 전체 삭제합니다
                </button>
                <button
                  className="btn-quiet"
                  onClick={() => {
                    setConfirmOpen(false);
                    openerRef.current?.focus();
                  }}
                >
                  취소
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
