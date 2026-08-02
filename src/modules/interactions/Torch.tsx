import { useRef, useState, type PointerEvent } from "react";

/** B1 프로토타입의 손전등 인터랙션 이전본 (문구·동작 동일) */
export function Torch() {
  const ref = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);

  function move(e: PointerEvent<HTMLDivElement>) {
    const t = ref.current;
    if (!t) return;
    const r = t.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    t.style.setProperty("--x", `${x}px`);
    t.style.setProperty("--y", `${y}px`);
    setLit(true);
  }

  function leave() {
    const t = ref.current;
    if (!t) return;
    t.style.setProperty("--x", "-100px");
    t.style.setProperty("--y", "-100px");
  }

  return (
    <>
      <div
        ref={ref}
        className={`torch${lit ? " lit" : ""}`}
        onPointerMove={move}
        onPointerDown={move}
        onPointerLeave={leave}
        role="img"
        aria-label="어두운 교실을 손끝으로 비추는 손전등 시연 — 비추는 곳만 보입니다"
      >
        <div className="scene">
          <span>속닥이는 두 명</span>
          <span>손 든 아이</span>
          <span>창가의 시선</span>
          <span>구겨진 쪽지</span>
          <span>빈 자리 하나</span>
          <span>웃음소리</span>
        </div>
        <div className="glow" />
        <div className="hint">
          🔦 <span>어두운 교실을 손끝으로 비춰보세요</span>
        </div>
      </div>
      <div className="torch-caption">비추는 곳만 보입니다 — 나머지는 그대로 어둠 속에.</div>
    </>
  );
}
