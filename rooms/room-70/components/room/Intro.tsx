import { useEffect, useRef } from "react";
import type { Failure } from "./Room";
import styles from "./Intro.module.css";

interface IntroProps {
  progress: number;
  ready: boolean;
  failure: Failure | null;
  leaving: boolean;
  onEnter(byKeyboard: boolean): void;
  onGone(): void;
  onDesk(): void;
}

/** Title card. The snow in the little globe rises while the room is being prepared. */
export default function Intro({ progress, ready, failure, leaving, onEnter, onGone, onDesk }: IntroProps) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // inside the hotel's page somebody may just be writing something else
    if (ready && (window.parent === window || document.hasFocus())) button.current?.focus({ preventScroll: true });
  }, [ready]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(onGone, 1600);
    return () => clearTimeout(timer);
  }, [leaving, onGone]);

  return (
    <section className={styles.intro} data-leaving={leaving || undefined} aria-hidden={leaving || undefined}>
      <div className={styles.card}>
        <Globe progress={failure ? 0 : progress} />
        <h1>The Mitzihorn Suite</h1>
        {failure ? (
          <>
            <p>
              {failure === "screen"
                ? "The room cannot be shown on this computer. It needs a browser with WebGL 2 and graphics acceleration."
                : failure === "rest"
                  ? "The graphics card of this computer needs a minute to recover. The room keeps trying and opens by itself."
                  : "Part of the room got stuck in the snow on its way here."}{" "}
              Reservations are open all the same.
            </p>
            <div className={styles.choices}>
              {failure !== "screen" && (
                <button type="button" className={styles.enter} onClick={() => location.reload()}>
                  Try again
                </button>
              )}
              <button type="button" className={styles.enter} onClick={onDesk}>
                Open the reservations
              </button>
            </div>
          </>
        ) : (
          <>
            <p>New Year&rsquo;s Eve, a few minutes to midnight. A warm room, a small balcony and a view of the mountain.</p>
            <button ref={button} type="button" className={styles.enter} onClick={(event) => onEnter(event.detail === 0)} disabled={!ready || leaving}>
              {ready ? "Open the door" : "Warming the room"}
            </button>
            <p className={styles.small}>Best with sound</p>
          </>
        )}
      </div>
    </section>
  );
}

function Globe({ progress }: { progress: number }) {
  const level = 118 - 44 * Math.min(1, Math.max(0, progress));
  return (
    <svg className={styles.globe} viewBox="0 0 160 170" role="img" aria-label={`Loading, ${Math.round(progress * 100)} percent`}>
      <defs>
        <clipPath id="intro-glass">
          <circle cx="80" cy="72" r="61" />
        </clipPath>
        <radialGradient id="intro-air" cx="0.42" cy="0.36" r="0.75">
          <stop offset="0" stopColor="#23435a" />
          <stop offset="1" stopColor="#0b1826" />
        </radialGradient>
      </defs>
      <circle cx="80" cy="72" r="61" fill="url(#intro-air)" />
      <g clipPath="url(#intro-glass)">
        {/* a mountain with two peaks */}
        <path d="M18 120C30 92 42 78 52 62L58 44L70 58C76 61 84 61 90 58L102 44L108 62C120 80 132 96 142 120Z" fill="#070d15" />
        <g className={styles.flakes} fill="#f3ecdc">
          {Array.from({ length: 26 }, (_, i) => (
            <circle key={i} cx={24 + ((i * 47) % 113)} cy={-4} r={0.8 + (i % 3) * 0.45} style={{ animationDelay: `${-((i * 0.83) % 7)}s`, animationDuration: `${5 + (i % 4) * 1.1}s` }} />
          ))}
        </g>
        <path className={styles.snow} style={{ translate: `0 ${level}px` }} d="M0 6C24 -3 44 9 66 3C90 -4 108 8 128 3C142 0 152 4 160 2V80H0Z" fill="#e9e3d5" />
        {/* the hotel */}
        <path d="M62 112V92L80 80L98 92V112Z" fill="#d9c9a5" />
        <path d="M58 94L80 78L102 94L99 97L80 84L61 97Z" fill="#f6f1e6" />
        <path d="M68 96h5v6h-5zM87 96h5v6h-5zM77.500 92h5v7h-5zM77.500 104h5v8h-5z" fill="#f0a23c" />
      </g>
      <circle cx="80" cy="72" r="61" fill="none" stroke="#c79a4b" strokeWidth="1.500" />
      <path d="M38 40C46 27 57 20 70 17" fill="none" stroke="#fff" strokeOpacity="0.500" strokeWidth="3" strokeLinecap="round" />
      <path d="M37 122C48 131 62 134 80 134C98 134 112 131 123 122L131 152C131 158 109 163 80 163C51 163 29 158 29 152Z" fill="#4a2c1a" stroke="#c79a4b" strokeWidth="1.500" />
    </svg>
  );
}
