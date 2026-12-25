import type { SVGProps } from "react";

export function Crest({ className }: { className?: string }) {
  return (
    <svg className={className} width="74" height="52" viewBox="0 0 74 52" fill="none" aria-hidden="true">
      <g stroke="currentColor" strokeWidth="1.35">
        <circle cx="37" cy="26" r="15.5" />
        <path d="M21.5 19H1l5 5h14.5M21 28H8l4.5 4.5H22M24 36H16l4.5 4.5h8M52.5 19H73l-5 5H53.5M53 28h13l-4.5 4.5H52M50 36h8l-4.5 4.5h-8" />
        <path d="M29 7.5l-1.7-3.7m17.7 3.7 1.7-3.7M21.5 12l-3.2-2.5m34.2 2.5 3.2-2.5" />
      </g>
      <path
        fill="currentColor"
        d="m37 1 3.25 19.15L47.5 15l-5.13 7.81L55 26l-12.63 3.19L47.5 37l-7.25-5.15L37 51l-3.25-19.15L26.5 37l5.13-7.81L19 26l12.63-3.19L26.5 15l7.25 5.15L37 1Z"
      />
      <path d="m37 17 2 7 5 2-5 2-2 7-2-7-5-2 5-2 2-7Z" fill="#443321" />
    </svg>
  );
}

const drawings = {
  sound: (
    <>
      <path d="M3 9h4l5-4v14l-5-4H3z" />
      <path d="M16 8.5a5.2 5.2 0 0 1 0 7m3-10a9.3 9.3 0 0 1 0 13" />
    </>
  ),
  silent: (
    <>
      <path d="M3 9h4l5-4v14l-5-4H3z" />
      <path d="m16.5 9.5 5 5m0-5-5 5" />
    </>
  ),
  key: (
    <>
      <circle cx="16.5" cy="7.5" r="4.75" />
      <path d="m13.2 10.8-10 10M4.8 19.2l2.65 2.6m.6-5.85 2.7 2.7" />
      <circle cx="17.55" cy="6.45" r=".7" fill="currentColor" />
    </>
  ),
  bulb: (
    <>
      <path d="M9 16c0-3.1-3.2-3.6-3.2-7.65A6.1 6.1 0 0 1 12 2.2a6.1 6.1 0 0 1 6.2 6.15C18.2 12.4 15 13 15 16zM9.5 19h5m-4 2.5h3M10 9l2 2 2-2m-2 2v4" />
    </>
  ),
  dark: (
    <>
      <path d="M2.5 2.5 21.5 21.5M9 16c0-3.1-3.2-3.6-3.2-7.7 0-.8.1-1.5.4-2.2M10 2.6a6 6 0 0 1 8.2 5.7c0 2.3-1 3.5-1.9 4.75M9 16h6M9.5 19h5m-4 2.5h3" />
    </>
  ),
  views: (
    <>
      <path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3M3 16v3a2 2 0 0 0 2 2h3" />
      <path d="M4.4 12s2.51-4.3 7.6-4.3 7.6 4.3 7.6 4.3-2.51 4.3-7.6 4.3S4.4 12 4.4 12Z" />
      <circle cx="12" cy="12" r="1.95" />
    </>
  ),
  up: <path d="m5.5 15 6.5-6.5 6.5 6.5" />,
  left: <path d="m15 5.5-6.5 6.5 6.5 6.5" />,
  right: <path d="m9 5.5 6.5 6.5L9 18.5" />,
  mouse: (
    <>
      <rect x="5.3" y="2" width="13.4" height="20" rx="6.7" />
      <path d="M12 6v4" />
    </>
  ),
  pointer: (
    <>
      <path d="m5 3 15.5 9-6.7 1.2L10 20 5 3Z" />
      <path d="m14 14 6 7" />
    </>
  ),
  drag: (
    <>
      <path d="M2 12h20M6 8l-4 4 4 4m12-8 4 4-4 4M12 2v20M8 6l4-4 4 4M8 18l4 4 4-4" />
    </>
  ),
  close: <path d="m5 5 14 14M5 19 19 5" />,
  check: <path d="m4 12 5 5L20 6" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="13" rx="2" />
      <path d="M15 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h.5" />
    </>
  ),
  date: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.3" />
      <path d="M7.5 3v5m9-5v5M3 11h18" />
    </>
  ),
  time: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  next: (
    <>
      <path d="M4 12h16m-6-6 6 6-6 6" />
    </>
  ),
  ticket: (
    <>
      <path d="M2 5h20v5a2 2 0 0 0 0 4v5H2v-5a2 2 0 0 0 0-4V5Z" />
      <path d="M15 5v3m0 3v2m0 3v3" />
    </>
  ),
  back: (
    <>
      <path d="M20 12H4m6-6-6 6 6 6" />
    </>
  ),
  arrowCorner: <path d="M5 19 19 5H8m11 0v11" />,
  user: (
    <>
      <circle cx="12" cy="7.5" r="4" />
      <path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" />
    </>
  ),
};
export type IconName = keyof typeof drawings;
export function Icon({
  name,
  size = 20,
  ...props
}: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {drawings[name]}
    </svg>
  );
}
