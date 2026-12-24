const icons = {
  sound: (
    <>
      <path d="M11 4 5.8 9H2.5v6h3.3l5.2 5z" />
      <path d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
    </>
  ),
  mute: (
    <>
      <path d="M11 4 5.8 9H2.5v6h3.3l5.2 5z" />
      <path d="m16 9 6 6m-6 0 6-6" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.3" y="5" width="17.4" height="16" rx="2.6" />
      <path d="M7.6 3v4m8.8-4v4M4 10.1h16M8 14h.3m3.6 0h.3m3.6 0h.3M8 17.5h.3m3.6 0h.3" />
    </>
  ),
  help: (
    <>
      <path d="M8.1 8.4a4 4 0 1 1 6.1 3.3c-1.3.83-2.2 1.3-2.2 3.2M12 19v.1" strokeWidth="2.2" />
    </>
  ),
  mouse: (
    <>
      <rect x="5" y="2" width="14" height="20" rx="7" />
      <path d="M12 6v4" />
    </>
  ),
  drag: (
    <>
      <path d="M3 12h18M7 8l-4 4 4 4m10-8 4 4-4 4" />
      <path d="M12 3v18m-4-14 4-4 4 4M8 17l4 4 4-4" />
    </>
  ),
  pointer: <path d="m4 3 6 17 2.7-6.3L20 11 4 3Zm9 11 6 6" />,
  reset: (
    <>
      <path d="M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6" />
    </>
  ),
  close: <path d="m5 5 14 14M19 5 5 19" />,
  prev: <path d="m15 5-7 7 7 7" />,
  next: <path d="m9 5 7 7-7 7" />,
  arrow: <path d="M3 12h18m-7-7 7 7-7 7" />,
  check: <path d="m4 12 5 5L20 6" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="13" rx="2" />
      <path d="M4 15H3V5q0-2 2-2h9q2 0 2 2" />
    </>
  ),
  light: (
    <>
      <path d="M9 17c0-4-4-4-4-9 0-8 14-8 14 0 0 5-4 5-4 9zM10 21h4" />
    </>
  ),
  push: (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" fill="#ed5039" />
    </>
  ),
};
export function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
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
      {icons[name]}
    </svg>
  );
}
export function Manta() {
  return (
    <svg
      className="mark"
      viewBox="0 0 76 64"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M38 18C31 18 30 16 28 11C25 16 31 20 24 20C15 20 8 15 2 15C16 22 16 38 32 41L38 58L44 41C60 38 60 22 74 15C68 15 61 20 52 20C45 20 51 16 48 11C46 16 45 18 38 18Z" />
      <path d="M11 19C20 25 23 35 34 37L38 49L42 37C53 35 56 25 65 19M20 23C25 26 30 26 34 23L38 30L42 23C46 26 51 26 56 23M26 27L34 32M50 27L42 32" />
      <path fill="currentColor" stroke="none" d="m38 1 1.6 5.3L45 8l-5.4 1.7L38 15l-1.6-5.3L31 8l5.4-1.7Z" />
    </svg>
  );
}
