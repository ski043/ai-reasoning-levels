// The volume line: where a volume lies on an item, and what it is called.
import { dbToGain, gainToDb } from '@shared/audio';

/** 100 % lies here; above it there is room up to 200 %. Quiet values get more room than their share, as in the ear. */
const FULL = 0.8;
/** Volume 0..2 to height 0..1. */
export const gainToHeight = (v: number): number => (v <= 1 ? FULL * Math.sqrt(Math.max(0, v)) : FULL + (1 - FULL) * Math.min(1, v - 1));
export const heightToGain = (h: number): number => (h <= FULL ? (Math.max(0, h) / FULL) ** 2 : 1 + Math.min(1, (h - FULL) / (1 - FULL)));

/** "−6.0 dB" */
export function gainLabel(v: number): string {
  if (v < 0.001) return 'Silent';
  const db = Math.round(gainToDb(v) * 10) / 10;
  return `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db).toFixed(1)} dB`;
}
export const gainBubble = (v: number): string => (v < 0.001 ? 'Silent' : `${gainLabel(v)} · ${Math.round(v * 100)} %`);
/** Tenths of a decibel, so the numbers shown are the numbers saved. */
export const tidyGain = (v: number): number => (v < 0.001 ? 0 : Math.min(2, Math.round(dbToGain(Math.round(gainToDb(v) * 10) / 10) * 1e5) / 1e5));
