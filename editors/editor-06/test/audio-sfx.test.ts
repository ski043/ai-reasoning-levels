import { describe, expect, it } from 'vitest';
import { SFX, sfxToWav, synthSfx } from '@shared/audio';
import { db, peak, rms } from './audio-helpers';

describe('sound effects', () => {
  it('has a good choice with unique ids and names', () => {
    expect(SFX.length).toBeGreaterThanOrEqual(24);
    expect(new Set(SFX.map((s) => s.id)).size).toBe(SFX.length);
    expect(new Set(SFX.map((s) => s.name)).size).toBe(SFX.length);
  });
  it.each(SFX.map((s) => [s.id, s.seconds] as const))('%s is clean, loud enough and always the same', (id, seconds) => {
    const { left, right } = synthSfx(id);
    expect(left.length).toBe(Math.round(seconds * 48000)); expect(right.length).toBe(left.length);
    expect(left.every(Number.isFinite) && right.every(Number.isFinite)).toBe(true);
    expect(db(Math.max(peak(left), peak(right)))).toBeCloseTo(-3, 1);
    expect(db(rms(left))).toBeGreaterThan(-36);
    // No click at either end, and no offset.
    for (const x of [left, right]) { expect(peak(x, 0, 2)).toBeLessThan(0.05); expect(peak(x, x.length - 3)).toBeLessThan(0.002); expect(Math.abs(x.reduce((a, b) => a + b, 0) / x.length)).toBeLessThan(0.003); }
    expect(synthSfx(id).left).toEqual(left);
  });
  it('comes as a WAV file', () => {
    const wav = sfxToWav('pop'), v = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.subarray(0, 4), ...wav.subarray(8, 12))).toBe('RIFFWAVE');
    expect([v.getUint16(22, true), v.getUint32(24, true), v.getUint32(40, true) + 44]).toEqual([2, 48000, wav.length]);
  });
  it('says when there is no such sound', () => { expect(() => synthSfx('nope')).toThrow('nope'); });
});
