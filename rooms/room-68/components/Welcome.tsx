"use client";
import { useEffect, useRef } from "react";

interface Props {
  progress: number;
  ready: boolean;
  broken: string | null;
  onEnter: () => void;
  onDesk: () => void;
}

export function Welcome({ progress, ready, broken, onEnter, onDesk }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ready) button.current?.focus({ preventScroll: true });
  }, [ready]);

  return (
    <section className={`welcome${ready ? " ready" : ""}`} aria-label="Welcome">
      <div className="welcome-text">
        <h1>
          Room 68
          <small>The Last Second</small>
        </h1>
        {broken ? (
          <>
            <p>This browser could not open the room in 3D. The front desk works all the same.</p>
            <button type="button" className="button main large" onClick={onDesk}>Go to the front desk</button>
          </>
        ) : (
          <>
            <p>
              Behind the great clock of the hotel, it has been one second to midnight for a very long time. The champagne is still pouring. The guests are still missing. Under the clock there is a red button.
            </p>
            <button type="button" className="button main large" ref={button} onClick={onEnter} disabled={!ready}>
              {ready ? "Step inside" : "Unlocking the door"}
              <span className="loading" style={{ transform: `scaleX(${ready ? 0 : Math.max(0.03, progress)})` }} />
            </button>
            <p className="how">Drag to look around. Click the floor or use W A S D to walk. Click things to use them.</p>
          </>
        )}
      </div>
    </section>
  );
}
