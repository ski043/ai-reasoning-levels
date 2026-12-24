// Colours are "#rrggbb" everywhere in a project.

export interface Hsv { /** 0..360 */ h: number; /** 0..1 */ s: number; /** 0..1 */ v: number }

/** Accepts "#abc", "abc", "#aabbcc" and "rgb(1, 2, 3)"; returns "#rrggbb" or null. */
export function parseColor(input: string): string | null {
  const text = input.trim().toLowerCase();
  const rgb = /^rgba?\((\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/.exec(text);
  if (rgb) {
    const parts = rgb.slice(1, 4).map(Number);
    return parts.every((n) => n <= 255) ? `#${parts.map(hex2).join('')}` : null;
  }
  const hex = text.replace(/^#/, '');
  if (/^[0-9a-f]{3}$/.test(hex)) return `#${[...hex].map((c) => c + c).join('')}`;
  return /^[0-9a-f]{6}$/.test(hex) ? `#${hex}` : null;
}

const hex2 = (n: number) => Math.round(n).toString(16).padStart(2, '0');

export function hexToHsv(color: string): Hsv {
  const hex = parseColor(color) ?? '#000000';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: max === 0 ? 0 : d / max, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return `#${[f(5), f(3), f(1)].map((c) => hex2(c * 255)).join('')}`;
}
