import { useEffect, useRef, useState } from "react";

/**
 * B1 프로토타입 호흡 앵커 이전본. 3회 호흡 사이클(들이쉬고 4초 / 내쉬고 4초).
 * 완료 시 onComplete, 진행 중 여부는 breathingRef 콜백으로 노출.
 */
export function BreathOrb({
  onComplete,
  onBreathingChange
}: {
  onComplete: () => void;
  onBreathingChange: (breathing: boolean) => void;
}) {
  const [label, setLabel] = useState("잠시, 화면만 바라보세요");
  const [count, setCount] = useState("호흡 앵커 · 3회");
  const [orbIn, setOrbIn] = useState(false);
  const [breathing, setBreathing] = useState(false);
  const [doneCycle, setDoneCycle] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    const list = timers.current;
    return () => list.forEach((t) => window.clearTimeout(t));
  }, []);

  function startBreath() {
    if (breathing || doneCycle) return;
    setBreathing(true);
    onBreathingChange(true);
    let cycle = 0;
    const loop = () => {
      cycle++;
      setLabel("들이쉬고 …");
      setOrbIn(true);
      timers.current.push(
        window.setTimeout(() => {
          setLabel("내쉬고 …");
          setOrbIn(false);
        }, 4000)
      );
      setCount(`호흡 앵커 · ${cycle} / 3`);
      if (cycle < 3) {
        timers.current.push(window.setTimeout(loop, 8000));
      } else {
        timers.current.push(
          window.setTimeout(() => {
            setLabel("좋아요. 이제 오늘의 교실로.");
            setBreathing(false);
            setDoneCycle(true);
            onBreathingChange(false);
          }, 8000)
        );
      }
    };
    loop();
  }

  return (
    <>
      <div className="breath-wrap">
        <div className={`breath-orb${orbIn ? " in" : ""}`} aria-hidden="true" />
        <div>
          <div className="breath-label" style={{ textAlign: "center" }} aria-live="polite">
            {label}
          </div>
          <div className="breath-count" style={{ textAlign: "center", marginTop: 10 }}>
            {count}
          </div>
        </div>
      </div>
      <button
        className="btn btn-beam"
        disabled={breathing}
        onClick={doneCycle ? onComplete : startBreath}
      >
        {doneCycle ? "관찰 시작하기" : "호흡 시작"}
      </button>
    </>
  );
}
