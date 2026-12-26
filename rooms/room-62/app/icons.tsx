export function Shell() {
  return (
    <svg
      width="47"
      height="46"
      viewBox="0 0 52 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M26 43 4 26Q0 15 9 15Q8 8 16 10Q19 4 23 6L26 3 29 6Q34 4 36 10Q44 8 43 15Q52 15 48 26Z" />
      <path d="M26 43 9 15M26 43 16 10M26 43 23 6M26 43 29 6M26 43 36 10M26 43 43 15M14 35 12 41 21 41M38 35 40 41 31 41" />
      <path d="M4 26 26 38 48 26M8 30 26 40 44 30" />
      <circle cx="26" cy="43" r="2.4" fill="currentColor" />
    </svg>
  );
}
export function Icon({
  name,
  size = 19,
}: {
  name:
    | "sound"
    | "silent"
    | "calendar"
    | "close"
    | "lamp"
    | "spark"
    | "walk"
    | "mouse"
    | "click"
    | "left"
    | "right"
    | "back"
    | "check"
    | "copy"
    | "key"
    | "clock"
    | "moon";
  size?: number;
}) {
  const contents = {
    sound: <path d="M2 10v4m4-9v14m4-11v8m4-13v18m4-14v10m4-7v4" />,
    silent: <path d="m3 3 18 18M2 10v4m4-5v10m4-6v3m4-13v8m4-4v8m4-5v4" />,
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="16" rx="2" />
        <path d="M8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2" />
      </>
    ),
    close: <path d="m5 5 14 14M5 19 19 5" />,
    lamp: <path d="M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9ZM9 20h6m-5 2h4M12 17v-6l-2-2m2 2 2-2" />,
    spark: <path d="M12 1c1.2 7.8 3 9.5 11 11-8 1-10 3.2-11 11C11 15 9 13 1 12c8-1.5 9.8-3.2 11-11Z" />,
    walk: <path d="m5 16 7-6 7 6M5 10l7-6 7 6" />,
    mouse: (
      <>
        <rect x="5" y="2" width="14" height="20" rx="7" />
        <path d="M12 6v4" />
      </>
    ),
    click: <path d="m6 6 14 6-6 2-2 6ZM3 3l1 1m4-3v2M1 8h2" />,
    left: <path d="m15 5-7 7 7 7" />,
    right: <path d="m9 5 7 7-7 7" />,
    back: <path d="M20 12H4m7-7-7 7 7 7" />,
    check: <path d="m4 13 5 5L20 6" />,
    copy: (
      <>
        <rect x="8" y="8" width="13" height="13" rx="2" />
        <path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9q0 2 2 2" />
      </>
    ),
    key: (
      <>
        <circle cx="8" cy="8" r="5" />
        <path d="m12 12 9 9m-4-4 3-3m-6 0 2-2" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9.5" />
        <path d="M12 6v6l4 2" />
      </>
    ),
    moon: <path d="M20.6 14A9 9 0 0 1 10 3a9 9 0 1 0 10.6 11Z" />,
  };
  return (
    <svg
      width={size}
      height={size}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {contents[name]}
    </svg>
  );
}
