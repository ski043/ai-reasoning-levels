const icons = {
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="3" />
      <path d="M8 3v4m8-4v4M4 10h16M8 14h1m3 0h1m3 0h.1M8 17h1m3 0h1" />
    </>
  ),
  sound: (
    <>
      <path d="M4 9h3l5-4v14l-5-4H4zM15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </>
  ),
  mute: <path d="M4 9h3l5-4v14l-5-4H4zM16 10l5 5m0-5-5 5" />,
  light: <path d="M9 17c0-4-4-4-4-9a7 7 0 1 1 14 0c0 5-4 5-4 9zM10 20h4m-3 2h2" />,
  reset: (
    <>
      <path d="M3.8 11a8.2 8.2 0 1 1 2 6.6M3.5 5.5v6h6" />
    </>
  ),
  mouse: (
    <>
      <rect x="5.6" y="2" width="12.8" height="20" rx="6.4" />
      <path d="M12 6v4" />
    </>
  ),
  close: <path d="M5 5l14 14m0-14L5 19" />,
  prev: <path d="m14 5-7 7 7 7" />,
  next: <path d="m10 5 7 7-7 7" />,
};
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {icons[name]}
    </svg>
  );
}
export function Crest() {
  return (
    <svg
      className="crest"
      width="49"
      height="56"
      viewBox="0 0 50 58"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      aria-hidden
    >
      <path d="M25 1 28 23 47 29 28 34 25 57 22 34 3 29 22 23Z" />
      <path d="M25 6v46M8 29h34M12 16l8 7m10 12 8 7M12 42l8-7m10-12 8-7" />
      <path d="M19 11a19 19 0 0 0-12 12m36 0a19 19 0 0 0-12-12M7 35a19 19 0 0 0 12 12m12 0a19 19 0 0 0 12-12" />
      <path fill="currentColor" d="m25 21 3 8-3 8-3-8z" />
    </svg>
  );
}
