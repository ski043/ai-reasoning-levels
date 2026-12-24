// The suite's lettering and symbols are drawn on the same little square grid
// as the in-room signage. Widths vary so descenders and spaces stay readable.
const glyphs: Record<string, string[]> = {
  W: ["##...##", "##...##", "##...##", "##...##", "##.#.##", "##.#.##", "#######", ".##.##."],
  S: [".#####", "##....", "##....", ".####.", "....##", "....##", "....##", "#####."],
  B: ["#####.", "##..##", "##..##", "#####.", "##..##", "##..##", "##..##", "#####."],
  M: ["##...##", "###.###", "#######", "##.#.##", "##...##", "##...##", "##...##", "##...##"],
  R: ["#####.", "##..##", "##..##", "#####.", "####..", "##.##.", "##..##", "##..##"],
  h: ["##...", "##...", "####.", "##.##", "##.##", "##.##", "##.##", "##.##"],
  a: [".....", ".....", "####.", "...##", ".####", "##.##", "##.##", ".####"],
  l: ["##", "##", "##", "##", "##", "##", "##", "##"],
  e: [".....", ".....", ".###.", "##.##", "#####", "##...", "##...", "####."],
  s: [".....", ".....", ".####", "##...", "####.", "...##", "...##", "####."],
  o: [".....", ".....", ".###.", "##.##", "##.##", "##.##", "##.##", ".###."],
  n: [".....", ".....", "####.", "##.##", "##.##", "##.##", "##.##", "##.##"],
  g: [".....", ".....", ".####", "##.##", "##.##", "##.##", ".####", "...##", "...##", "####."],
  u: [".....", ".....", "##.##", "##.##", "##.##", "##.##", "##.##", ".####"],
  i: ["##", "..", "##", "##", "##", "##", "##", "##"],
  t: [".##..", ".##..", "#####", ".##..", ".##..", ".##..", ".##..", "..###"],
  k: ["##...", "##...", "##.##", "####.", "###..", "####.", "##.##", "##.##"],
  y: [".....", ".....", "##.##", "##.##", "##.##", "##.##", ".####", "...##", "...##", "####."],
  v: [".....", ".....", "##.##", "##.##", "##.##", "##.##", "##.##", ".###."],
  r: ["....", "....", "####", "##..", "##..", "##..", "##..", "##.."],
  " ": ["..."],
};
export function Lettering({ value }: { value: string }) {
  let offset = 0,
    path = "";
  for (const letter of value) {
    const rows = glyphs[letter];
    rows.forEach((line, y) => {
      for (const match of line.matchAll(/#+/g)) {
        const len = match[0].length;
        path += "M" + (offset + match.index!) + " " + y + "h" + len + "v1h-" + len + "z";
      }
    });
    offset += rows[0].length + 1;
  }
  return (
    <svg aria-hidden="true" className="lettering" shapeRendering="crispEdges" viewBox={`0 0 ${offset - 1} 10`}>
      <path fill="currentColor" d={path} />
    </svg>
  );
}

export function Whale() {
  return (
    <svg className="whale" viewBox="0 0 27 23" shapeRendering="crispEdges" aria-hidden="true">
      <path fill="#67edeb" d="M7 1h2v1h1v2H8V3H7zM3 4h3v1h1v2H5V6H3zM12 4h2v2h-2z" />
      <path
        fill="#103350"
        d="M4 7h11v1h2v2h2v3h1v-2h-1V8h4v1h1V8h3v5h-1v2h-2v2h-2v2h-3v1h-3v2h-4v-1H5v-1H3v-1H1v-2H0v-6h1V9h3z"
      />
      <path fill="#48cbdb" d="M5 8h9v1h2v2h2v3h3v-3h-1V9h2v1h2V9h2v3h-1v2h-2v2h-2v1h-4v1H2v-2H1v-4h1v-2h3z" />
      <path fill="#78fff1" d="M5 8h9v1h-9v1H3v1H2v-1h1V9h2zM10 11h2v1h-2zM14 12h1v1h-1zM24 9h2v1h-2z" />
      <path fill="#2679ac" d="M11 16h6v-1h4v-1h2v2h-2v1h-3v2h-5v-1h-2z" />
      <path fill="#fff1cf" d="M2 16h6v1h4v1h5v1h-2v1H6v-1H4v-1H2z" />
      <path fill="#45acdb" d="M10 16h3v1h2v1h1v3h-3v-1h-2v-2h-1z" />
      <path fill="#0e2943" d="M5 13h2v2H5z" />
      <path fill="#ff9b81" d="M7 15h2v1H7z" />
    </svg>
  );
}

const paths = {
  calendar: "M3 1h2v2h6V1h2v2h2v12H1V3h2zM3 7v6h10V7zM5 9h2v2H5zM9 9h2v2H9z",
  mute: "M1 6h3V5h1V4h1V3h2v10H6v-1H5v-1H4v-1H1zM10 6h2v1h1V6h2v2h-1v1h1v2h-2v-1h-1v1h-2V9h1V8h-1z",
  sound: "M1 6h3V5h1V4h1V3h2v10H6v-1H5v-1H4v-1H1zM10 5h1v1h1v4h-1v1h-1zM12 2h1v1h1v2h1v6h-1v2h-1v1h-1v-2h1V4h-1z",
  expand: "M1 1h5v2H3v3H1zM10 1h5v5h-2V3h-3zM1 10h2v3h3v2H1zM13 10h2v5h-5v-2h3z",
  shrink: "M4 1h2v5H1V4h3zM10 1h2v3h3v2h-5zM1 10h5v5H4v-3H1zM10 10h5v2h-3v3h-2z",
  lamp: "M6 1h4v1h2v2h1v4h-1v1h-1v2H5V9H4V8H3V4h1V2h2zM6 3v1H5v3h1v1h1v1h2V8h1V7h1V4h-1V3zM6 12h4v2H9v1H7v-1H6z",
  mouse: "M5 0h6v1h2v2h1v10h-1v2h-2v1H5v-1H3v-2H2V3h1V1h2zM5 2v1H4v10h1v1h6v-1h1V3h-1V2H9v5H7V2z",
  hand: "M7 0h2v1h1v5h3v1h2v6h-1v2h-1v1H6v-1H5v-2H4v-1H3v-2H2V8h1V7h2v1h1V1h1zM1 3h3v1H1zM3 0h1v1h1v1H3zM12 0h1v2h-2V1h1zM12 3h3v1h-3z",
  close:
    "M2 2h2v1h1v1h1v1h1v1h2V5h1V4h1V3h1V2h2v2h-1v1h-1v1h-1v1h-1v2h1v1h1v1h1v1h1v2h-2v-1h-1v-1h-1v-1H9v-1H7v1H6v1H5v1H4v1H2v-2h1v-1h1v-1h1V9h1V7H5V6H4V5H3V4H2z",
  arrow: "M5 2h2v1h1v1h1v1h1v1h1v1h1v2h-1v1h-1v1H9v1H8v1H7v1H5v-2h1v-1h1v-1h1V9h1V7H8V6H7V5H6V4H5z",
  check:
    "M1 8h2v1h1v1h1v1h1v-1h1V9h1V8h1V7h1V6h1V5h1V4h1V3h2v3h-1v1h-1v1h-1v1h-1v1h-1v1H9v1H8v1H7v1H5v-1H4v-1H3v-1H2v-1H1z",
};
export type SymbolName = keyof typeof paths;
export function Icon({ name }: { name: SymbolName }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="icon" shapeRendering="crispEdges">
      <path d={paths[name]} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
