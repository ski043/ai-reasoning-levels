const icons = {
  lights: (
    <>
      <path d="M8.8 16c0-3-3.25-3.25-3.25-7.55a6.45 6.45 0 0 1 12.9 0c0 4.3-3.25 4.55-3.25 7.55zM9 19h6m-5 3h4M10 9l2 2 2-2m-2 2v5" />
    </>
  ),
  sound: (
    <>
      <path d="M3 9h4l5-4v14l-5-4H3zM16 8c2.4 2 2.4 6 0 8M19 5q6 7 0 14" />
    </>
  ),
  muted: <path d="M3 9h4l5-4v14l-5-4H3zM16 10l5 5m-5 0 5-5" />,
  key: (
    <>
      <circle cx="7" cy="16" r="4.25" />
      <path d="M10 13 20 3l2 2m-6 2 2.5 2.5" />
    </>
  ),
  moon: (
    <>
      <path d="M20.9 13.8C18 22.4 5.5 21.1 3.4 13.1 2 7.8 5.7 3.3 10.3 2.7a8.24 8.24 0 0 0 10.6 11.1Z" />
      <path d="M17.6 2.2v6M14.6 5.2h6" />
    </>
  ),
  mouse: (
    <>
      <rect x="5.3" y="2" width="13.4" height="20" rx="6.7" />
      <path d="M12 6v4" />
    </>
  ),
  click: <path d="M7 7l13 5.7L14.7 15l-2.2 5.7L7 7zM3 11l-1 1M11 2l-1 2M2 2l2 2" />,
  arrow: <path d="M4 12h16m-6-6 6 6-6 6" />,
  close: <path d="M6 6l12 12m0-12L6 18" />,
  back: <path d="M20 12H4m6-6-6 6 6 6" />,
  chevron: <path d="M9 5l7 7-7 7" />,
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4m8-4v4" />
    </>
  ),
}
export function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}
