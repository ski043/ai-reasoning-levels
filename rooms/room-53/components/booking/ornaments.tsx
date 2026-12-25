// Every picture in the ledger, drawn as SVG by hand.

import { useId } from "react";
import s from "./booking.module.css";

type IconName =
  | "close"
  | "left"
  | "right"
  | "copy"
  | "check"
  | "hourglass"
  | "moon"
  | "cross"
  | "ash"
  | "search"
  | "quill"
  | "alert";

const PATHS: Record<IconName, string> = {
  close: "M6 6l12 12M18 6L6 18",
  left: "M14.5 5.5L8 12l6.5 6.5",
  right: "M9.5 5.5L16 12l-6.5 6.5",
  copy: "M9 9h10v11H9zM15 9V4H5v11h4",
  check: "M4.5 12.5l5 5L19.5 7",
  hourglass:
    "M6 3h12M6 21h12M7.5 3c0 5 3 6.5 4.5 9-1.500 2.500-4.500 4-4.500 9M16.5 3c0 5-3 6.500-4.500 9 1.500 2.500 4.500 4 4.500 9",
  moon: "M19 14.500A8 8 0 0 1 9.500 5a8 8 0 1 0 9.500 9.500z",
  cross: "M7 7l10 10M17 7L7 17",
  ash: "M5 19h14M8 15c0-3 2-4 2-7 2 2 3 3 3 5 1-.500 1.500-1.500 1.500-2.500 1.500 1.500 2 3 2 4.500",
  search: "M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.500 15.500L21 21",
  quill: "M20 3C11 4 6.500 10 5.500 18.500M20 3c.500 6-3.500 11-11 11.500M5.500 18.500L4 21",
  alert: "M12 4l9 16H3zM12 10v4M12 17.200v.100",
};

export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** A six-armed snowflake; spins while a request is on its way. */
export function Snowflake({ size = 16, spin = false }: { size?: number; spin?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="-12 -12 24 24"
      className={spin ? s.spin : undefined}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      aria-hidden="true"
      focusable="false"
    >
      {[0, 60, 120, 180, 240, 300].map((a) => (
        <path key={a} d="M0 0V-10M0-6.5l-2.8-2.6M0-6.5l2.8-2.6" transform={`rotate(${a})`} />
      ))}
    </svg>
  );
}

// A wax blob: a circle whose edge wanders.
const WAX_EDGE = (() => {
  const points: string[] = [];
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const r = 44 + 2.6 * Math.sin(5 * a + 1) + 1.7 * Math.sin(9 * a + 4) + 1.1 * Math.sin(2 * a);
    points.push(`${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`);
  }
  return `M${points.join("L")}Z`;
})();

export function WaxSeal({
  size = 84,
  tone = "red",
  label = "53",
}: {
  size?: number;
  tone?: "red" | "pine" | "moon";
  label?: string;
}) {
  const id = useId();
  const [light, mid, dark] = {
    red: ["#b8443d", "#7d2023", "#470d12"],
    pine: ["#4d7a5c", "#234a35", "#0f2619"],
    moon: ["#6b84ab", "#344d74", "#18253d"],
  }[tone];
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id} cx="36%" cy="30%" r="75%">
          <stop offset="0" stopColor={light} />
          <stop offset="0.55" stopColor={mid} />
          <stop offset="1" stopColor={dark} />
        </radialGradient>
      </defs>
      <path d={WAX_EDGE} fill={`url(#${id})`} />
      <circle cx="50" cy="50" r="31" fill="none" stroke={dark} strokeWidth="3" />
      <circle cx="50.8" cy="51" r="31" fill="none" stroke={light} strokeWidth="1" opacity="0.7" />
      <g fill="none" stroke={light} strokeWidth="1.2" opacity="0.6">
        {Array.from({ length: 24 }, (_, i) => (
          <path key={i} d="M50 23.5v2.6" transform={`rotate(${i * 15} 50 50)`} />
        ))}
      </g>
      <text x="51" y="61.5" textAnchor="middle" className={s.sealText} fill={dark}>
        {label}
      </text>
      <text x="50" y="60.5" textAnchor="middle" className={s.sealText} fill="#f4cdb0">
        {label}
      </text>
    </svg>
  );
}

export function Holly({ flip = false }: { flip?: boolean }) {
  // One prickly leaf, pointing east from its stalk.
  const leaf =
    "M0 0C3-1 4-4 4-7.500 6-4.500 9-4 11.500-8.500 12.500-5 16-4 19.500-6.500 19.500-3 22-1 27 0 22 1 19.500 3 19.500 6.500 16 4 12.500 5 11.500 8.500 9 4 6 4.500 4 7.500 4 4 3 1 0 0Z";
  return (
    <svg
      width="55"
      height="44"
      viewBox="-6 -20 39 38"
      className={flip ? s.hollyRight : s.hollyLeft}
      aria-hidden="true"
      focusable="false"
    >
      {[
        ["rotate(-34)", "#3f7650"],
        ["rotate(22) scale(.9)", "#2d5e40"],
      ].map(([turn, fill]) => (
        <g key={turn} transform={turn}>
          <path d={leaf} fill={fill} stroke="#0e2316" strokeWidth=".7" strokeLinejoin="round" />
          <path d="M1 0Q12-1 24 0" stroke="#a9cbae" strokeWidth=".6" fill="none" opacity=".65" />
          <path d="M8-.5l4-4M14-.6l3-3M8-.3l4 4M14-.4l3 3" stroke="#a9cbae" strokeWidth=".4" opacity=".45" />
        </g>
      ))}
      {[
        [0.5, -2.5],
        [-1.5, 3],
        [4, 1.8],
      ].map(([x, y]) => (
        <g key={`${x} ${y}`}>
          <circle cx={x} cy={y} r="3.2" fill="#a8292d" stroke="#4d0e12" strokeWidth=".5" />
          <circle cx={x - 1} cy={y - 1.1} r=".9" fill="#f8c2b0" />
        </g>
      ))}
    </svg>
  );
}

/** A candle that burns down as the hold runs out. */
export function Candle({ left }: { left: number }) {
  const height = 8 + 30 * Math.min(1, Math.max(0, left));
  const top = 48 - height;
  return (
    <svg width="34" height="62" viewBox="0 -8 34 62" aria-hidden="true" focusable="false">
      <circle cx="17" cy={top - 7} r="13" className={s.glow} />
      <rect x="11" y={top} width="12" height={height} rx="1.5" fill="#f3e6c4" stroke="#a88d5c" />
      <path d={`M11.5 ${top + 1}q2 8 3.500 1q1 4 2.500 0z`} fill="#e4d2a4" />
      <path d={`M17 ${top}v-4`} stroke="#3b2a17" strokeWidth="1.3" />
      <path
        className={s.flame}
        d={`M17 ${top - 16}c4 5 5 8 3 10.500a3.800 3.800 0 0 1-6 0c-2-2.500-1-5.500 3-10.500z`}
        fill="#f4a93c"
      />
      <ellipse cx="17" cy={top - 7} rx="1.600" ry="3" fill="#fff3c2" />
      <path d="M5 48h24l-3 5H8z" fill="#b08d4f" stroke="#6f5126" />
    </svg>
  );
}

export function SnowGlobe() {
  const id = useId();
  return (
    <svg width="132" height="150" viewBox="0 0 132 150" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id} cx="38%" cy="30%" r="75%">
          <stop offset="0" stopColor="#e8f0f8" />
          <stop offset="0.5" stopColor="#8fa6c4" />
          <stop offset="1" stopColor="#2c4166" />
        </radialGradient>
        <clipPath id={`${id}c`}>
          <circle cx="66" cy="62" r="55" />
        </clipPath>
      </defs>
      <circle cx="66" cy="62" r="56" fill={`url(#${id})`} />
      <g clipPath={`url(#${id}c)`}>
        <path d="M0 96q34-16 66-6t66-2v50H0z" fill="#f4f1ea" />
        <path d="M42 68l22-19 22 19z" fill="#7d2023" />
        <rect x="47" y="68" width="34" height="26" fill="#6b4329" />
        <rect x="52" y="74" width="9" height="9" fill="#ffd27a" />
        <rect x="68" y="76" width="8" height="18" fill="#2a170c" />
        <path d="M100 52l12 20h-6l10 17H84l10-17h-6z" fill="#1f4a32" />
        <path d="M24 66l9 15h-5l8 14H12l8-14h-5z" fill="#2b5a3f" />
        {[
          [30, 30], [52, 20], [84, 26], [100, 40], [20, 52], [70, 40], [44, 46], [92, 16],
          [110, 66], [62, 10], [36, 14],
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={i % 3 ? 1.6 : 2.4} fill="#fff" className={s.flake} />
        ))}
      </g>
      <path d="M26 40a46 46 0 0 1 30-24" stroke="#fff" strokeWidth="4" strokeLinecap="round" fill="none" opacity=".7" />
      <circle cx="66" cy="62" r="56" fill="none" stroke="#dfe8f2" strokeOpacity=".7" />
      <path d="M28 108h76l8 28H20z" fill="#4a2c19" />
      <path d="M28 108h76l1.500 5h-79z" fill="#c9a460" />
      <path d="M22 129h88l2 7H20z" fill="#c9a460" />
      <rect x="49" y="117" width="34" height="9" rx="1.500" fill="#d9b877" />
    </svg>
  );
}

/** Brass corner fitting for the leather cover. */
export function Corner({ className }: { className: string }) {
  const id = useId();
  return (
    <svg className={className} width="42" height="42" viewBox="0 0 42 42" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f6e2ae" />
          <stop offset="0.45" stopColor="#b89150" />
          <stop offset="1" stopColor="#6b4c20" />
        </linearGradient>
      </defs>
      <path d="M0 6Q0 0 6 0h36L34 9Q22 9 15.500 15.500 9 22 9 34L0 42Z" fill={`url(#${id})`} />
      <path d="M3.500 33V7q0-3.500 3.500-3.500h26" fill="none" stroke="#5a3f18" strokeWidth=".8" />
      <circle cx="9.500" cy="9.500" r="2.600" fill="#7a5a28" />
      <circle cx="9" cy="9" r="1.300" fill="#f6e2ae" />
    </svg>
  );
}
