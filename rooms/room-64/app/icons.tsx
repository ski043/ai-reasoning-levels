import type { ReactNode } from "react";

const paths = {
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2.4" />
      <path d="M3 10h18M8 3v4m8-4v4M8 14h2m4 0h2m-8 3.5h2" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 9h3l5-4v14l-5-4H4z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.2 5.7a8.7 8.7 0 0 1 0 12.6" />
    </>
  ),
  mute: (
    <>
      <path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9a2.55 2.55 0 0 1 5.07.46c0 2.5-2.57 2.12-2.57 4" />
      <circle cx="12" cy="16.65" r=".44" fill="currentColor" />
    </>
  ),
  close: <path d="M5.5 5.5l13 13m0-13-13 13" />,
  back: <path d="M14.5 5.5 8 12l6.5 6.5" />,
  next: <path d="m9.5 5.5 6.5 6.5-6.5 6.5" />,
  arrow: <path d="M3.5 12h16m-6-6 6 6-6 6" />,
  northEast: <path d="M5.5 18.5 18 6M6.5 6H18v11.5" />,
  drag: (
    <>
      <path d="M6 12H2m0 0 2.5-2.5M2 12l2.5 2.5M18 12h4m0 0-2.5-2.5M22 12l-2.5 2.5" />
      <rect x="8.5" y="4" width="7" height="16" rx="3.5" />
      <path d="M12 7v2.5" />
    </>
  ),
  cursor: <path d="m4 3 16.4 8-7.2 2.1-2.7 7.3z" />,
  moon: (
    <>
      <path d="M19.8 14.5a8.7 8.7 0 0 1-10.3-11 8.8 8.8 0 1 0 10.3 11Z" />
      <path d="m16.5 2.4.9 3.2 3.1.9-3.1.9-.9 3.1-.9-3.1-3.1-.9 3.1-.9z" strokeWidth="1" />
    </>
  ),
  balcony: (
    <>
      <path d="M2.5 11h19M4 11v9h16v-9M8 12v8m4-8v8m4-8v8M5 8V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M12 3v5" />
    </>
  ),
  home: (
    <>
      <path d="m2.5 11 9.5-8 9.5 8M5 9v11h14V9M10 20v-7h4v7" />
    </>
  ),
  tea: (
    <>
      <path d="M3 9h14v3a7 7 0 1 1-14 0ZM17 10h1.5a3 3 0 1 1 0 6H16M3 21h15M6.5 6C5 4 8 4 6.5 2m4 4c-1.5-2 1.5-2 0-4" />
    </>
  ),
  bulb: (
    <>
      <path d="M8.5 16c0-3-3.2-3-3.2-7.1a6.7 6.7 0 1 1 13.4 0c0 4-3.2 4.2-3.2 7.1ZM9 19h6m-4.5 2.4h3" />
      <path d="m10 9 2 2 2-2m-2 2v4.5" />
    </>
  ),
  button: (
    <>
      <ellipse cx="12" cy="9" rx="8" ry="5" />
      <path d="M4 9v6c0 6.7 16 6.7 16 0V9" />
    </>
  ),
  check: <path d="m4.5 12 5.3 5.3 9.7-10" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="13" rx="2" />
      <path d="M5 16H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2h10a1 1 0 0 1 1 1v1" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="5" />
      <path d="m11.5 11.5 9-9m-2 2 2.6 2.6m-5.3.1 1.8 1.8" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6.5V12l4.25 2.5" />
    </>
  ),
  down: <path d="m6 9.5 6 5.5 6-5.5" />,
} satisfies Record<string, ReactNode>;
export type IconName = keyof typeof paths;
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}

export function Crest({ size = 46 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 52 52"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5.4 35.5a22.6 22.6 0 1 1 41.2 0M15 45.6a22.6 22.6 0 0 0 22 0" />
      <circle cx="20" cy="17.6" r="6.1" fill="currentColor" stroke="none" />
      <path d="M4.5 34.4c7.9-1.9 14.7-8 20.2-14h3.2C33 27 39.6 32 47.5 34.4M23.5 22l-3.4 6.7 5.2-3.6 2 1.7 1.7-2 4.7 4.1-3.2-5.6M5 38h42M9 41.9h14m5 0h14" />
      <path d="m34 11 1.05 2.9L38 15l-2.95.9L34 19l-1-3.1-3-.9 3-1.1z" fill="currentColor" stroke="none" />
    </svg>
  );
}
