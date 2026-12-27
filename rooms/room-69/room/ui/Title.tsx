/** What one sees before stepping inside. It is there at once; the room behind it follows when it has been loaded. */
import type { Front } from "../front";
import css from "./Title.module.css";
import { useFront } from "./useFront";

const PICTURES = ["globe", "window", "bed", "heart", "fireworks", "stars"];

type Props = { front: Front; onEnter: () => void; onRetry: () => void };

export function Title({ front, onEnter, onRetry }: Props) {
  const { phase, progress, problem, entered } = useFront(front);
  if (phase === "room" || (phase === "loading" && entered)) return null;
  const failed = phase === "failed";
  return (
    <section className={css.title} data-phase={phase} aria-labelledby="title">
      {failed ? <Pictures /> : <Globe full={phase === "loading" ? progress : 1} />}
      <div className={css.words}>
        <p className={css.when}>New Year’s Eve, five minutes to midnight</p>
        <h1 id="title">The Paperweight Suite</h1>
        {failed ? (
          <p className={css.about} role="alert">
            For now there are only pictures of the room. {problem} The front desk is open all the same.
          </p>
        ) : (
          <p className={css.about}>A hotel room inside a snow globe, which stands on a table in that same hotel room.</p>
        )}
        <div className={css.choice}>
          {failed ? (
            <button type="button" className={css.enter} onClick={onRetry}>Try again</button>
          ) : (
            <button type="button" className={css.enter} disabled={phase !== "title"} onClick={onEnter} style={{ "--full": phase === "loading" ? progress : 1 } as React.CSSProperties}>
              {phase === "loading" ? "Lighting the fire" : "Step inside"}
            </button>
          )}
          <button type="button" className={css.book} onClick={() => front.openDesk("book")}>Book a stay</button>
        </div>
        {!failed && <p className={css.hint} role={problem ? "status" : undefined}>{problem || "Best with the sound on."}</p>}
      </div>
    </section>
  );
}

/** Taken in the room itself, for screens that cannot show it. */
function Pictures() {
  return (
    <div className={css.pictures} aria-hidden="true">
      {PICTURES.map((name, k) => <img key={name} src={`/pictures/${name}.avif`} alt="" style={{ animationDelay: `${k * 6}s` }} />)}
    </div>
  );
}

/** Drawn exactly where the real globe will appear. The snow in it rises while the room is being loaded. */
function Globe({ full }: { full: number }) {
  const level = 186 - 150 * full;
  return (
    <svg className={css.globe} viewBox="0 0 200 250" aria-hidden="true">
      <defs>
        <clipPath id="glass"><circle cx="100" cy="100" r="97" /></clipPath>
      </defs>
      <g clipPath="url(#glass)">
        <g className={css.flakes}>
          {Array.from({ length: 26 }, (_, k) => (
            <circle key={k} cx={8 + ((k * 71) % 184)} cy={0} r={1 + ((k * 7) % 5) * 0.32} style={{ animationDelay: `${-((k * 37) % 50) / 10}s`, animationDuration: `${4 + (k % 4) * 0.9}s` }} />
          ))}
        </g>
        <path className={css.snow} style={{ transform: `translateY(${level}px)` }} d="M-4 10 C 30 -4 58 2 92 6 S 160 0 204 12 V 220 H -4 Z" />
      </g>
      <circle className={css.glass} cx="100" cy="100" r="97" />
      <path className={css.foot} d="M44 182 h112 l10 26 q2 12 -8 12 h-116 q-10 0 -8 -12 z" />
    </svg>
  );
}
