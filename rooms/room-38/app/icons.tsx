export const icons = {
  calendar: (
    <>
      <rect x="3" y="4.8" width="18" height="16.2" rx="3" />
      <path d="M3 10h18M7.5 3v4m9-4v4M7 14h1m3.5 0h1m3.5 0h1M7 17.5h1m3.5 0h1" />
    </>
  ),
  audio: (
    <>
      <path d="M11.5 3.8 6.1 8H3v8h3.1l5.4 4.2ZM15.5 8a5.7 5.7 0 0 1 0 8M18.4 4.9a10 10 0 0 1 0 14.2" />
    </>
  ),
  mute: (
    <>
      <path d="M11.5 3.8 6.1 8H3v8h3.1l5.4 4.2ZM16 9.5l5.5 5.4m0-5.4L16 15" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9.4" />
      <path d="M9 9a3.1 3.1 0 0 1 6.2 0c0 2.6-3.2 2.8-3.2 5m0 3v.1" />
    </>
  ),
  reset: (
    <>
      <path d="M3.5 4v5.5H9M4 9a8.4 8.4 0 1 1 .71 7" />
    </>
  ),
  bulb: (
    <>
      <path d="M9 17h6M10 20.3h4M9 15c-.3-1.8-3.1-3-3.1-6.3a6.1 6.1 0 1 1 12.2 0c0 3.3-2.8 4.5-3.1 6.3" />
    </>
  ),
  button: (
    <>
      <ellipse cx="12" cy="10" rx="6" ry="3.3" />
      <path d="M6 10v3c0 3.8 12 3.8 12 0v-3M6 11c-6 2.5-5 8.5 6 8.5s12-6 6-8.5" />
    </>
  ),
  mouse: (
    <>
      <rect x="5.5" y="1.5" width="13" height="21" rx="6.5" />
      <path d="M12 6v4.3" />
    </>
  ),
  close: <path d="m5 5 14 14M5 19 19 5" />,
  left: <path d="m14.5 5-7 7 7 7" />,
  right: <path d="m9.5 5 7 7-7 7" />,
  arrow: <path d="M3 12h17m-6-6 6 6-6 6" />,
  check: <path d="m4 12 5 5L20 6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2.5" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="8.5" width="11.2" height="12.6" rx="2.3" />
      <path d="M15.5 8.5V5a2 2 0 0 0-2-2H5.9a2 2 0 0 0-2 2v8.8a2 2 0 0 0 2 2h3" />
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
export function Emblem() {
  return (
    <svg
      className="emblem"
      width="76"
      height="58"
      viewBox="-44 -32 88 64"
      fill="currentColor"
      aria-hidden="true"
    >
      <circle r="16" fill="none" stroke="currentColor" strokeWidth="1.1" />
      {[1, -1].map((s) => (
        <g key={s} transform={`scale(${s},1)`}>
          <path d="M17-5h26L39-1H18Zm1 7h18l-4 3H17zm-2 6h13l-4 3H14Z" />
          <path d="M0-31 3.8-4.7 12-12 5-2.9 16 0 5 2.9 12 12 3.8 4.7 0 31Z" />
        </g>
      ))}
      <path fill="#423019" d="M0-12 2 0 0 12 -2 0Z" />
    </svg>
  );
}
