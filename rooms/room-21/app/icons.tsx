import type { ReactNode } from "react";

const drawings = {
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="3" />
      <path d="M7.7 3v4m8.6-4v4M4 10h16" />
      <path strokeWidth="2.2" d="M8.5 14h.01m3.49 0h.01m3.49 0h.01M8.5 17.5h.01m3.49 0h.01" />
    </>
  ),
  muted: <path d="M11.7 4.5 6.5 9H3v6h3.5l5.2 4.5zM16.5 9.5l5 5m0-5-5 5" />,
  sound: (
    <path d="M11 4.5 5.8 9H2.5v6h3.3l5.2 4.5zM15.1 8.7a4.6 4.6 0 0 1 0 6.6m2.7-9.4a8.4 8.4 0 0 1 0 12.2" />
  ),
  light: (
    <>
      <path d="M9.5 18.5h5M10.5 21.3h3M9.3 16c0-2.1-2.75-2.9-2.75-6.1a5.45 5.45 0 0 1 10.9 0c0 3.2-2.75 4-2.75 6.1zM12 1v1m8 1.4-1.4 1.3M4 3.4l1.4 1.3M1.8 10h1.7m17 0h1.7" />
    </>
  ),
  dark: (
    <path d="M9.5 18.5h5M10.5 21.3h3M9.3 16c0-2.1-2.75-2.9-2.75-6.1a5.45 5.45 0 0 1 10.9 0c0 3.2-2.75 4-2.75 6.1z" />
  ),
  view: (
    <>
      <circle cx="6.5" cy="15.5" r="4.4" />
      <circle cx="17.5" cy="15.5" r="4.4" />
      <path d="m2.3 14.2 3.4-9.1a1.7 1.7 0 0 1 1.6-1.2h2c.9 0 1.6.7 1.6 1.6v10m2.2 0v-10c0-.9.7-1.6 1.6-1.6h2c.8 0 1.3.5 1.6 1.2l3.4 9.1M11 8h2" />
    </>
  ),
  reset: (
    <>
      <path d="M3.2 10a9 9 0 1 1 1.2 7M3.2 4v6h6" />
      <circle cx="12" cy="12" r="2.4" />
    </>
  ),
  expand: <path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5" />,
  shrink: <path d="M4 9h5V4m6 0v5h5m0 6h-5v5m-6 0v-5H4" />,
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.3 9a2.75 2.75 0 0 1 5.45.5c0 2.1-2.75 2.2-2.75 4.2" />
      <path d="M12 17h.01" strokeWidth="2.5" />
    </>
  ),
  mouse: (
    <>
      <rect x="5.2" y="2" width="13.6" height="20" rx="6.8" />
      <path d="M12 6v4" />
    </>
  ),
  arrow: <path d="M4 12h15M13 5l7 7-7 7" />,
  diagonal: <path d="M5.1 18.9 18 6M6.8 6H18v11.2" />,
  left: <path d="m14.5 5-7 7 7 7" />,
  right: <path d="m9.5 5 7 7-7 7" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  check: <path d="m4 12 5 5L20 6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6.8v5.5l3.7 2" />
    </>
  ),
  person: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.2a7.7 6 0 0 1 15 0" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="12" height="13" rx="2" />
      <path d="M15 5v-.2A1.8 1.8 0 0 0 13.2 3H5.7A1.7 1.7 0 0 0 4 4.7v8.6C4 14.3 4.7 15 6 15" />
    </>
  ),
  wait: <path d="M6 3h12M6 21h12M7 3v3c0 3 5 4 5 6s-5 3-5 6v3M17 3v3c0 3-5 4-5 6s5 3 5 6v3" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-9v.1" />
    </>
  ),
  search: (
    <>
      <circle cx="10" cy="10" r="6.8" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof drawings;
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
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
    >
      {drawings[name]}
    </svg>
  );
}

export function Emblem() {
  return (
    <svg
      className="emblem"
      viewBox="0 0 54 52"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.55"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M26.9 41C19 41 7.5 34.1 3 22.1c1.1-3.6 2.7-5.4 6.4-6.4 1-5.2 3.6-7.7 8-7.7C20 3.6 23.1 2 27 2s7 1.6 9.6 6c4.4 0 7 2.5 8 7.7 3.7 1 5.3 2.8 6.4 6.4C46.5 34.1 35 41 26.9 41Z" />
      <path d="M27 40.7C19.7 36 11.6 24.6 9.4 15.7M27 40.7C23.1 33.1 18.2 19 17.4 8M27 40.7V2m0 38.7C34.3 36 42.4 24.6 44.6 15.7M27 40.7C30.9 33.1 35.8 19 36.6 8M10 43c7 3.5 10.2-2 17-2s10 5.5 17 2M14 48c5 1.6 8-2.4 13-2.4s8 4 13 2.4" />
    </svg>
  );
}
