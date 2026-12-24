/** Small drawings for buttons, all on a 24 by 24 grid. */
const base = { width: 22, height: 22, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

export const Porthole = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="5.6" />
    <path d="M7 13.4c1.7-1.2 3.3-1.2 5 0s3.300 1.200 5 0" />
  </svg>
);
export const Lamp = ({ on }: { on: boolean }) => (
  <svg {...base}>
    <path d="M6.500 11.500a5.500 5.500 0 0 1 11 0z" fill={on ? "currentColor" : "none"} />
    <path d="M12 6V2.800M8.500 14.500c-.6 1.700.6 2.600 0 4.700M12 14.500c-.6 2.200.6 3.700 0 6.500M15.500 14.500c-.6 1.700.6 2.600 0 4.700" />
  </svg>
);
export const RedButton = () => (
  <svg {...base}>
    <path d="M6.500 13.500a5.500 5.500 0 0 1 11 0z" fill="#d3202a" stroke="#d3202a" />
    <path d="M4 13.500h16v2.700a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
  </svg>
);
export const Key = () => (
  <svg {...base}>
    <circle cx="8" cy="8" r="4.300" />
    <path d="m11.200 11.200 8.300 8.300M16 16l-2 2M18.800 18.800l-1.700 1.700" />
  </svg>
);
export const Ear = ({ muted }: { muted: boolean }) => (
  <svg {...base}>
    <path d="M4.500 9.800v4.400h3.200l4.300 3.600V6.200L7.700 9.800z" />
    {muted ? <path d="m16 9.500 5 5M21 9.500l-5 5" /> : <path d="M15.500 9a4.400 4.400 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11" />}
  </svg>
);
export const Question = () => (
  <svg {...base}>
    <circle cx="12" cy="12" r="9" />
    <path d="M9.700 9.600a2.400 2.400 0 1 1 3.500 2.200c-.8.400-1.200.9-1.200 1.800M12 16.700v.1" />
  </svg>
);
export const Cross = () => (
  <svg {...base}>
    <path d="m6.500 6.500 11 11M17.500 6.500l-11 11" />
  </svg>
);
export const Arrow = ({ left = false }: { left?: boolean }) => (
  <svg {...base} style={left ? { transform: "scaleX(-1)" } : undefined}>
    <path d="M5 12h14M13.500 6.500 19 12l-5.500 5.500" />
  </svg>
);

/** The hotel's mark: a star over a wave that might be a window. */
export const Crest = () => (
  <svg width="54" height="54" viewBox="0 0 54 54" fill="none" stroke="currentColor" strokeWidth="1.500" aria-hidden="true">
    <circle cx="27" cy="27" r="25" />
    <circle cx="27" cy="27" r="21.500" strokeWidth=".8" />
    <path d="m27 10.500 2.300 6.200 6.600.3-5.200 4.100 1.800 6.300-5.500-3.600-5.500 3.600 1.800-6.300-5.200-4.100 6.600-.3z" fill="currentColor" strokeWidth=".5" />
    <path d="M9 33.500c3-2.200 6-2.200 9 0s6 2.200 9 0 6-2.200 9 0 6 2.200 9 0M12.500 39c2.400-1.700 4.800-1.700 7.250 0s4.800 1.700 7.250 0 4.800-1.700 7.250 0 4.800 1.700 7.250 0M18.500 44c1.400-1 2.800-1 4.250 0s2.800 1 4.250 0 2.800-1 4.250 0 2.800 1 4.250 0" strokeLinecap="round" />
  </svg>
);
