import { useState } from "react";
import { consentCopy, CONSENT_VERSION } from "../content/consent";
import { recordConsent } from "../services/profile";

/**
 * 연구 참여 동의 화면 (세션 진입 전 게이트).
 * 문구는 임시본(TEMPORARY_REQUIRES_RESEARCHER_APPROVAL) — src/content/consent.ts에서 교체.
 */
export function ConsentScreen({ onConsented }: { onConsented: () => void }) {
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);

  async function agree() {
    if (!checked || saving) return;
    setSaving(true);
    await recordConsent(CONSENT_VERSION);
    onConsented();
  }

  return (
    <div className="launcher consent">
      <div className="frame">
        <div className="eyebrow">SEC 21일 · 연구용 MVP</div>
        <h1>{consentCopy.title}</h1>
        <p className="sub">{consentCopy.intro}</p>

        {consentCopy.sections.map((sec) => (
          <div className="card-note" key={sec.heading}>
            <b style={{ color: "#DCE2F2" }}>{sec.heading}</b>
            <ul style={{ margin: "8px 0 0 18px" }}>
              {sec.items.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        ))}
        <p className="sub">{consentCopy.contact}</p>

        <label
          style={{
            display: "flex",
            gap: 10,
            alignItems: "flex-start",
            fontSize: 14,
            lineHeight: 1.7,
            color: "#DCE2F2",
            cursor: "pointer"
          }}
        >
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => setChecked(e.target.checked)}
            style={{ marginTop: 4, width: 18, height: 18 }}
          />
          <span>{consentCopy.checkboxLabel}</span>
        </label>

        <button
          className="entry"
          style={{
            textAlign: "center",
            background: checked ? "#FFC96B" : "#232E52",
            color: checked ? "#3A2A08" : "#5B6788",
            fontWeight: 700
          }}
          disabled={!checked || saving}
          onClick={() => void agree()}
        >
          {consentCopy.agreeButton}
        </button>
        <div className="foot">{consentCopy.declineNote}</div>
      </div>
    </div>
  );
}
