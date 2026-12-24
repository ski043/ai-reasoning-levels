export type RGBA = [number, number, number, number];

const NAMED: Record<string, string> = {
  white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', lime: '#00ff00', blue: '#0000ff',
  yellow: '#ffff00', cyan: '#00ffff', aqua: '#00ffff', magenta: '#ff00ff', fuchsia: '#ff00ff', orange: '#ffa500',
  purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', silver: '#c0c0c0', maroon: '#800000',
  olive: '#808000', teal: '#008080', navy: '#000080', brown: '#a52a2a', gold: '#ffd700', violet: '#ee82ee',
  indigo: '#4b0082', coral: '#ff7f50', crimson: '#dc143c', salmon: '#fa8072', khaki: '#f0e68c', beige: '#f5f5dc',
  ivory: '#fffff0', lavender: '#e6e6fa', turquoise: '#40e0d0', tomato: '#ff6347', orchid: '#da70d6',
  skyblue: '#87ceeb', limegreen: '#32cd32', hotpink: '#ff69b4', darkred: '#8b0000', darkblue: '#00008b',
  darkgreen: '#006400', lightgray: '#d3d3d3', darkgray: '#a9a9a9', lightblue: '#add8e6', yellowgreen: '#9acd32',
  transparent: '#00000000',
};

export function isColor(s: unknown): boolean {
  return typeof s === 'string' && tryParseColor(s) !== null;
}

export function tryParseColor(input: string): RGBA | null {
  let s = input.trim().toLowerCase();
  if (s in NAMED) s = NAMED[s]!;
  const hex = /^#([0-9a-f]{3,8})$/.exec(s);
  if (hex) {
    let h = hex[1]!;
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), h.length === 8 ? n(6) : 1];
  }
  const fn = /^(rgb|rgba|hsl|hsla)\(([^)]*)\)$/.exec(s);
  if (!fn) return null;
  const parts = fn[2]!.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (p: string, scale: number) => (p.endsWith('%') ? (parseFloat(p) / 100) * scale : parseFloat(p));
  const a = parts[3] === undefined ? 1 : num(parts[3], 1);
  if (!Number.isFinite(a)) return null;
  if (fn[1]!.startsWith('rgb')) {
    const c = parts.slice(0, 3).map((p) => num(p, 255) / 255);
    if (c.some((v) => !Number.isFinite(v))) return null;
    return [c[0]!, c[1]!, c[2]!, a];
  }
  const h = parseFloat(parts[0]!);
  const sat = num(parts[1]!, 1);
  const l = num(parts[2]!, 1);
  if (![h, sat, l].every(Number.isFinite)) return null;
  const f = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
    return l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4), a];
}

export function parseColor(s: string | undefined | null, fallback: RGBA = [1, 1, 1, 1]): RGBA {
  return (s ? tryParseColor(s) : null) ?? fallback;
}

export function cssColor(c: RGBA, alpha = 1): string {
  const b = (v: number) => Math.round(v * 255);
  return `rgba(${b(c[0])},${b(c[1])},${b(c[2])},${+(c[3] * alpha).toFixed(4)})`;
}
