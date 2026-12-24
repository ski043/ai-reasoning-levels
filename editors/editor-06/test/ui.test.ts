// The pure parts of the design system.
import { describe, expect, it } from 'vitest';
import { filterOptions } from '../src/client/ui/Combobox';
import { visibleRange } from '../src/client/ui/Grid';
import { hexToHsv, hsvToHex, parseColor } from '../src/client/ui/lib/color';
import { decimalsOf, evalMath, formatNumber, roundTo } from '../src/client/ui/lib/number';
import { fitPanels } from '../src/client/ui/lib/panels';
import { formatDuration, formatPosition, formatSpan, formatTimecode, parseTimecode, readTime } from '../src/client/ui/lib/timecode';

describe('numbers', () => {
  it('evaluates what people type', () => {
    expect(evalMath('12')).toBe(12);
    expect(evalMath('100/3')).toBeCloseTo(33.3333, 3);
    expect(evalMath('(16+4)*2-1')).toBe(39);
    expect(evalMath('2+3*4')).toBe(14);
    expect(evalMath('1,5')).toBe(1.5);
    expect(evalMath('1,920.5')).toBe(1920.5);
    expect(evalMath('-5')).toBe(-5);
    expect(evalMath('3*-2')).toBe(-6);
    expect(evalMath('.5')).toBe(0.5);
    expect(evalMath('6 × 7')).toBe(42);
  });
  it('works on the current value', () => {
    expect(evalMath('+10', 5)).toBe(15);
    expect(evalMath('*2', -5)).toBe(-10);
    expect(evalMath('/4', 10)).toBe(2.5);
    expect(evalMath('-=3', 10)).toBe(7);
    expect(evalMath('+10/2', 1)).toBe(6);
  });
  it('refuses nonsense', () => {
    for (const text of ['', 'abc', '1/0', '2+', '(1', '1..2', '5 5x', ')']) expect(evalMath(text), text).toBeNull();
  });
  it('formats and rounds', () => {
    expect(formatNumber(-0.001, 1)).toBe('0.0');
    expect(formatNumber(4.5, 1, true)).toBe('+4.5');
    expect(formatNumber(0, 0, true)).toBe('0');
    expect(decimalsOf(0.05)).toBe(2);
    expect(decimalsOf(1)).toBe(0);
    expect(decimalsOf(1e-7)).toBe(7);
    expect(roundTo(0.30000000000000004, 0.1)).toBe(0.3);
    expect(roundTo(17, 5, 1)).toBe(16);
  });
});

describe('timecode', () => {
  it('shows real time', () => {
    expect(formatTimecode(0, 30)).toBe('00:00:00:00');
    expect(formatTimecode(2517, 30)).toBe('00:01:23:27');
    expect(formatTimecode(3600 * 25, 25)).toBe('01:00:00:00');
    // One hour of 29.97 fps has 107892 frames.
    expect(formatTimecode(107893, 29.97)).toBe('01:00:00:00');
  });
  it('comes back to the same frame', () => {
    for (const fps of [23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 12.5]) {
      for (let n = 0; n < 200_000; n += 377) for (const write of [formatTimecode, formatPosition, formatSpan]) expect(parseTimecode(write(n, fps), fps), `${write(n, fps)} at ${fps}`).toBe(n);
    }
  });
  it('reads every way of writing a position', () => {
    expect(parseTimecode('1:23', 30)).toBe(83 * 30);
    expect(parseTimecode('1:23.5', 30)).toBe(83.5 * 30);
    // As on the ruler and on YouTube: three numbers begin with the hours. Frames always say so.
    expect(parseTimecode('1:02:03', 30)).toBe(3723 * 30);
    expect(parseTimecode('1:23 10f', 30)).toBe(83 * 30 + 10);
    expect(parseTimecode('1:23 10 frames', 30)).toBe(83 * 30 + 10);
    expect(parseTimecode('90f', 30)).toBe(90);
    expect(parseTimecode('12,5', 30)).toBe(375);
    expect(parseTimecode('1m 20s', 30)).toBe(2400);
    expect(parseTimecode('+10', 30, 100)).toBe(400);
    expect(parseTimecode('-15f', 30, 100)).toBe(85);
    expect(parseTimecode('-10', 30, 100)).toBe(0);
    for (const text of ['', 'x', '1:', ':5', '1:2:3:4:5', '+']) expect(parseTimecode(text, 30), text).toBeNull();
  });
  it('means the same in every field, also for a distance', () => {
    const typed = ['+2', '-5f', '−5f', '7', '0:12', '-1:02', '1.5 s', '+0,5s', '1s 15f'].map((t) => readTime(t, 30));
    expect(typed.map((t) => t!.frames)).toEqual([60, -5, -5, 210, 360, -1860, 45, 15, 45]);
    expect(typed.map((t) => t!.relative)).toEqual([true, true, true, false, false, true, false, true, false]);
    for (const text of ['', '+', 'x', '1:2:3:4:5', '--3', 'f']) expect(readTime(text, 30), text).toBeNull();
  });
  it('writes the unit of whatever is not minutes and seconds', () => {
    expect([0, 12, 510, 522, 108_003].map((n) => formatPosition(n, 30))).toEqual(['0:00', '0:00 12f', '0:17', '0:17 12f', '1:00:00 3f']);
    expect([0, 12, 30, 45, -45, 1953].map((n) => formatSpan(n, 30))).toEqual(['0f', '12f', '1s', '1s 15f', '1s 15f', '1:05 3f']);
  });
  it('writes lengths', () => {
    expect(formatDuration(7)).toBe('0:07');
    expect(formatDuration(83.4)).toBe('1:23');
    expect(formatDuration(59.7)).toBe('1:00');
    expect(formatDuration(3723)).toBe('1:02:03');
    expect(formatDuration(7.46, true)).toBe('0:07.5');
    expect(formatDuration(59.98, true)).toBe('1:00.0');
  });
});

describe('colour', () => {
  it('reads and converts', () => {
    expect(parseColor('F63')).toBe('#ff6633');
    expect(parseColor(' #FF6B35 ')).toBe('#ff6b35');
    expect(parseColor('rgb(255, 0, 16)')).toBe('#ff0010');
    expect(parseColor('rgb(256, 0, 16)')).toBeNull();
    expect(parseColor('blue')).toBeNull();
    for (const c of ['#000000', '#ffffff', '#ff6b35', '#4d7ea8', '#010203', '#00ff7f', '#7f7f80']) expect(hsvToHex(hexToHsv(c))).toBe(c);
  });
});

describe('panels', () => {
  const side = { want: 300, min: 240 }, middle = { min: 360 };
  it('gives the rest to the flexible one', () => expect(fitPanels(1224, [side, middle, side])).toEqual([300, 624, 300]));
  it('makes the others give way first', () => {
    const [a, b, c] = fitPanels(900, [{ want: 500, min: 240 }, middle, { want: 300, min: 260 }]);
    expect(b).toBe(360);
    expect(a + b + c).toBe(900);
    expect(a).toBeGreaterThanOrEqual(240);
    expect(c).toBeGreaterThanOrEqual(260);
  });
  it('keeps minimums when nothing fits', () => expect(fitPanels(600, [side, middle, side])).toEqual([240, 120, 240]));
  it('leaves folded ones out', () => expect(fitPanels(1000, [{ ...side, collapsed: true }, middle, side])).toEqual([0, 700, 300]));
});

describe('lists', () => {
  it('draws only what is on screen', () => {
    expect(visibleRange({ count: 5000, columns: 3, rowHeight: 100, scrollTop: 1000, height: 300, extra: 1 })).toEqual([27, 42]);
    expect(visibleRange({ count: 4, columns: 3, rowHeight: 100, scrollTop: 0, height: 300, extra: 3 })).toEqual([0, 4]);
    expect(visibleRange({ count: 0, columns: 3, rowHeight: 100, scrollTop: 0, height: 300, extra: 3 })).toEqual([0, 0]);
  });
  it('finds without accents and puts beginnings first', () => {
    const options = ['Old Türkçe', 'Türkçe', 'Deutsch'].map((label) => ({ value: label, label }));
    expect(filterOptions(options, 'turk').map((o) => o.label)).toEqual(['Türkçe', 'Old Türkçe']);
    expect(filterOptions(options, 'x')).toEqual([]);
  });
});
