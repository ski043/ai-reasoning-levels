const paths = {
  calendar:
    "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2",
  mute: "M11 4 5.5 9H2v6h3.5l5.5 5zM16 9l6 6m0-6-6 6",
  sound: "M11 4 5.5 9H2v6h3.5l5.5 5zM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14",
  full: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  reset: "M3 10a9 9 0 1 1 1.5 7M3 4v6h6",
  light: "M9 18h6M10 21h4M9 15c0-3-3-3-3-7A6 6 0 1 1 18 8c0 4-3 4-3 7z",
  mouse: "M5 10a7 7 0 0 1 14 0v4a7 7 0 0 1-14 0zM12 7v4",
  close: "M5 5l14 14M19 5 5 19",
  left: "m15 6-6 6 6 6",
  right: "m9 6 6 6-6 6",
};
export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
