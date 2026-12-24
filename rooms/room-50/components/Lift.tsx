"use client";
import { useEffect, useRef, useState } from "react";

const PASSING: [depth: number, text: string][] = [
  [0, "Going down. Please keep your fins inside the lift."],
  [200, "Passing the last of the daylight."],
  [700, "You may want to swallow once or twice."],
  [1150, "Midnight, all day long."],
  [1700, "Somebody large is humming. That is normal."],
  [2250, "Nearly there. Mind the volcano."],
];

/** Where the needle points on the way: lobby, last light, midnight, sea bed. */
const DIAL: [part: number, degrees: number][] = [[0, -76], [0.08, -34], [0.4, 18], [1, 74]];
const angle = (part: number) => {
  const i = Math.max(1, DIAL.findIndex(([p]) => part <= p));
  const [a, b] = [DIAL[i - 1], DIAL[i]];
  return a[1] + ((b[1] - a[1]) * (part - a[0])) / (b[0] - a[0]);
};

const round = (n: number) => n.toFixed(1);
/** One half of the doors: brass inlaid in dark wood, a star that breaks open in the middle, waves below. */
const RAYS = Array.from({ length: 19 }, (_, i) => {
  const a = Math.PI / 2 + ((i + 0.5) / 19) * Math.PI;
  const w = i % 2 ? 0.011 : 0.034;
  const far = i % 2 ? 1400 : 640 + 110 * ((i / 2) % 2);
  const at = (r: number, o: number) => `${round(500 + r * Math.cos(a + o))} ${round(500 - r * Math.sin(a + o))}`;
  return `M${at(238, 0)}L${at(far, w)}L${at(far + (i % 2 ? 0 : 60), 0)}L${at(far, -w)}z`;
});
const SCALES = Array.from({ length: 6 * 12 }, (_, i) => {
  const row = 5 - Math.floor(i / 12);
  return { x: 500 - (i % 12) * 84 + (row % 2 ? 42 : 0), y: 1016 - row * 21 };
});

const Door = ({ right = false }: { right?: boolean }) => (
  <div className={`door ${right ? "right" : "left"}`}>
    <svg viewBox={`${right ? 0 : -400} 0 900 1000`} preserveAspectRatio={`${right ? "xMin" : "xMax"}YMid slice`} aria-hidden="true">
      <defs>
        <linearGradient id={`brass-${right}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f2d79a" />
          <stop offset=".45" stopColor="#b98a3c" />
          <stop offset="1" stopColor="#7a5820" />
        </linearGradient>
        <radialGradient id={`wood-${right}`} gradientUnits="userSpaceOnUse" cx={right ? 0 : 500} cy="430" r="880">
          <stop offset="0" stopColor="#1f4a5a" />
          <stop offset=".5" stopColor="#102a38" />
          <stop offset="1" stopColor="#07141d" />
        </radialGradient>
      </defs>
      <rect x="-400" width="1300" height="1000" fill={`url(#wood-${right})`} />
      <g transform={right ? "translate(500 0) scale(-1 1)" : undefined} fill={`url(#brass-${right})`} stroke={`url(#brass-${right})`}>
        {RAYS.map((d) => (
          <path key={d} d={d} stroke="none" opacity=".62" />
        ))}
        {SCALES.map(({ x, y }) => (
          <g key={`${x} ${y}`} strokeWidth="1.500">
            <circle cx={x} cy={y} r="42" fill="#0b202c" />
            <circle cx={x} cy={y} r="31" fill="none" opacity=".75" />
            <circle cx={x} cy={y} r="20" fill="none" opacity=".55" />
          </g>
        ))}
      </g>
    </svg>
  </div>
);

/** The way down is the loading screen. When the room is ready, the doors open by themselves. */
export function Lift({ progress, open, bed, onGone }: { progress: number; open: boolean; bed: number; onGone: () => void }) {
  const number = useRef<HTMLSpanElement>(null);
  const needle = useRef<SVGGElement>(null);
  const [stop, setStop] = useState(0);
  const [apart, setApart] = useState(false);
  const goal = useRef({ progress, open });
  useEffect(() => {
    goal.current = { progress, open };
  }, [progress, open]);

  useEffect(() => {
    let depth = 0;
    let last = performance.now();
    let raf = 0;
    let there = 0;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const run = (t: number) => {
      const dt = Math.min((t - last) / 1000, 0.1);
      last = t;
      const { progress: p, open: ready } = goal.current;
      // never quite there until the room is
      const want = ready ? bed : bed * 0.96 * p;
      const speed = calm ? 9999 : ready ? 2400 : 900;
      depth += Math.min(Math.max(want - depth, 0), speed * dt, Math.max((want - depth) * (ready ? 5 : 2.4) * dt, 40 * dt));
      if (ready && bed - depth < 2) depth = bed;
      if (number.current) number.current.textContent = Math.round(depth).toLocaleString("en-US");
      needle.current?.setAttribute("transform", `rotate(${angle(depth / bed)} 110 112)`);
      setStop(PASSING.findLastIndex(([d]) => depth >= d));
      if (depth === bed) there ||= t;
      if (there && t - there > (calm ? 0 : 260)) setApart(true);
      else raf = requestAnimationFrame(run);
    };
    raf = requestAnimationFrame(run);
    return () => cancelAnimationFrame(raf);
  }, [bed]);

  useEffect(() => {
    if (!apart) return;
    const t = setTimeout(onGone, 1700);
    return () => clearTimeout(t);
  }, [apart, onGone]);

  return (
    <div className={`lift${apart ? " apart" : ""}`} role="status" aria-label={apart ? "The room is open" : "The lift is on its way down to the room"}>
      <Door />
      <Door right />
      <div className="car">
        <svg className="dial" viewBox="0 0 220 128" aria-hidden="true">
          <path d="M6 112a104 104 0 0 1 208 0v8H6z" className="face" />
          <path d="M26 112a84 84 0 0 1 168 0" className="arc" />
          <path id="lift-names" d="M18 112a92 92 0 0 1 184 0" fill="none" />
          {([["LOBBY", "2%", "start"], ["LAST LIGHT", "31%", "middle"], ["MIDNIGHT", "60%", "middle"], ["SEA BED", "98%", "end"]] as const).map(([name, offset, anchor]) => (
            <text key={name} textAnchor={anchor}>
              <textPath href="#lift-names" startOffset={offset}>
                {name}
              </textPath>
            </text>
          ))}
          <g ref={needle} transform="rotate(-76 110 112)">
            <path d="M107.500 116 109.400 40 110 34l.6 6 1.900 76z" className="hand" />
          </g>
          <circle cx="110" cy="112" r="6" className="hub" />
        </svg>
        <p className="depth">
          <span ref={number}>0</span>
          <small> metres down</small>
        </p>
        <p className="passing" key={stop}>
          {PASSING[Math.max(stop, 0)][1]}
        </p>
      </div>
    </div>
  );
}
