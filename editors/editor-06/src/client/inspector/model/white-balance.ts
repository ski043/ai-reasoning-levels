import type { ColorAdjust } from '@shared/types';
import { parseHex } from '@shared/render';

const linear = (v: number) => { const x = Math.max(v, 1) / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const limited = (v: number) => Math.max(-100, Math.min(100, Math.round(v))) || undefined;

/**
 * Temperature and tint that make `hex` grey, starting from the present ones. This is the reverse of what the compositor
 * does with them: channel gains of 2^(0.42 w + 0.16 m), 2^(-0.3 m) and 2^(-0.62 w + 0.16 m) in linear light.
 */
export function neutralise(hex: string, now: ColorAdjust = {}): Pick<ColorAdjust, 'temperature' | 'tint'> {
  const [r, g, b] = parseHex(hex).map(linear) as [number, number, number];
  const warm = -Math.log2(r / b) / 1.04, tint = -(Math.log2(r / g) + 0.42 * warm) / 0.46;
  return { temperature: limited((now.temperature ?? 0) + warm * 100), tint: limited((now.tint ?? 0) + tint * 100) };
}
