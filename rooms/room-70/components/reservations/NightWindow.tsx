import { memo } from "react";
import styles from "./NightWindow.module.css";

/** past: bricked up; unknown: not loaded yet; free: lamp on, curtains open; taken: shutters closed. */
export type NightLook = "past" | "unknown" | "free" | "taken" | "yours";

export interface NightWindowProps {
  date: string;
  look: NightLook;
  /** Read out by screen readers, for example "Friday 1 January 2027, free". */
  label: string;
  chosen?: boolean;
  /** The pointer is about to choose this night. */
  previewed?: boolean;
  isToday?: boolean;
  /** An old night of the stay that is being moved. */
  isOldNight?: boolean;
  tag?: "arrive" | "leave";
  /** Only one window at a time can be reached with the Tab key; the arrow keys do the rest. */
  tabbable?: boolean;
}

/** One night of the hotel front. Clicks and keys are handled by the front as a whole. */
export const NightWindow = memo(function NightWindow(props: NightWindowProps) {
  const { date, look, label, chosen = false, previewed = false, tag } = props;
  const closedForGuests = look === "past" || look === "unknown";
  return (
    <button
      type="button"
      className={styles.window}
      data-date={date}
      data-look={look}
      data-chosen={chosen || undefined}
      data-previewed={previewed || undefined}
      data-old={props.isOldNight || undefined}
      aria-label={label}
      aria-pressed={closedForGuests ? undefined : chosen}
      aria-current={props.isToday ? "date" : undefined}
      disabled={look === "past"}
      aria-disabled={look === "unknown" || undefined}
      tabIndex={props.tabbable ? 0 : -1}
      style={{ "--lamp-delay": `${lampDelay(date)}ms` } as React.CSSProperties}
    >
      <WindowDrawing look={look} number={Number(date.slice(8))} isToday={props.isToday} />
      {tag && (
        <span className={styles.tag} aria-hidden="true">
          {tag}
        </span>
      )}
    </button>
  );
});

/** The lamps do not all go on at once. */
const lampDelay = (date: string) => (Number(date.slice(8)) * 137 + Number(date.slice(5, 7)) * 61) % 520;

/** The picture alone, also used for the legend. The style sheet decides which layers are visible. */
export function WindowDrawing({ look, number, isToday }: { look: NightLook; number?: number; isToday?: boolean }) {
  // Written twice: dark on the lit glass, where closing curtains cover it, and light on top of everything else.
  const digits = (className: string) =>
    number !== undefined && (
      <text className={className} x="24" y="41" textAnchor="middle">
        {number}
      </text>
    );
  return (
    <svg className={styles.drawing} viewBox="0 0 48 56" aria-hidden="true">
      {look === "past" ? (
        <>
          <path className={styles.brickedOpening} d={OPENING} />
          <path className={styles.mortar} d="M8 17H40M8 25H40M8 33H40M8 41H40M19 9V17M30 9V17M14 17V25M25 17V25M36 17V25M19 25V33M30 25V33M14 33V41M25 33V41M36 33V41M19 41V50M30 41V50" />
        </>
      ) : (
        <>
          <path className={styles.night} d={OPENING} />
          <svg x="8" y="8" width="32" height="42" viewBox="8 8 32 42">
            <g className={styles.lit}>
              <rect x="8" y="8" width="32" height="42" fill="url(#reservations-lamp)" />
              <path className={styles.openCurtains} d="M8 8H19C18.6 18 15 27 10.8 31L11.8 50H8ZM40 8H29C29.4 18 33 27 37.2 31L36.2 50H40Z" />
              <path className={styles.tieBack} d="M8 31.4H11.4M40 31.4H36.6" />
              {digits(`${styles.number} ${styles.darkNumber}`)}
            </g>
            <ClosedCurtain side="left" />
            <ClosedCurtain side="right" />
            <g className={styles.shutters}>
              <path className={styles.shutterLeaf} d="M8 8H23.5V50H8ZM24.5 8H40V50H24.5Z" />
              <path className={styles.slats} d={SLATS} />
              <path className={styles.hearts} d={`${heart(15.8)}${heart(32.2)}`} />
            </g>
          </svg>
          <path className={styles.glazingBar} d="M8 21.5H40M24 8V21.5" />
          <g className={styles.key}>
            <circle cx="17.6" cy="15.6" r="2.7" />
            <path d="M20.4 15.6H31.6M28.2 15.6V18.6M31 15.6V18.2" />
          </g>
          <path className={styles.surround} fillRule="evenodd" d={`M4.5 52V13Q4.5 4 24 4Q43.5 4 43.5 13V52Z${OPENING}`} />
          <path className={styles.snow} d="M1.5 51.6C2 48.4 6 47.2 9.5 48.2C13 46.4 18 46.8 21 48.2C25 46.6 30 46.8 33 48.4C37 46.8 45.6 47 46.5 51.6Z" />
        </>
      )}
      <rect className={styles.sill} x="1" y="51" width="46" height="3.4" rx="0.8" />
      {digits(`${styles.number} ${styles.frontNumber}`)}
      {isToday && <path className={styles.today} d="M15 44.6H33" />}
    </svg>
  );
}

const OPENING = "M8 50V14.5Q8 8 24 8Q40 8 40 14.5V50Z";
const SLATS = [22.5, 26, 29.5, 33, 36.5, 40, 43.5].map((y) => `M10 ${y}H21.6M26.4 ${y}H38`).join("");

/** The heart that is sawn into every decent Alpine shutter. */
const heart = (x: number) => `M${x} 18.4C${x - 4.4} 15 ${x - 2.4} 11.8 ${x} 14C${x + 2.4} 11.8 ${x + 4.4} 15 ${x} 18.4Z`;

/** Half of the curtain, which is drawn when a night is chosen. */
function ClosedCurtain({ side }: { side: "left" | "right" }) {
  const x = side === "left" ? 8 : 24;
  return (
    <g className={side === "left" ? styles.leftCurtain : styles.rightCurtain}>
      <rect className={styles.cloth} x={x} y="8" width="16.2" height="42" />
      <path className={styles.foldShade} d={`M${x + 3} 8V50M${x + 8} 8V50M${x + 13} 8V50`} />
      <path className={styles.foldLight} d={`M${x + 5.2} 8V50M${x + 10.4} 8V50`} />
    </g>
  );
}

/** Shared paint; rendered once per hotel front. */
export function WindowPaint() {
  return (
    <svg className={styles.paint} aria-hidden="true">
      <radialGradient id="reservations-lamp" cx="0.5" cy="0.62" r="0.75">
        <stop offset="0" stopColor="#ffedbd" />
        <stop offset="0.5" stopColor="#f8c974" />
        <stop offset="1" stopColor="#dd9141" />
      </radialGradient>
    </svg>
  );
}
