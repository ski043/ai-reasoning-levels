// Human readable times and sizes.

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** mm:ss:ff (h:mm:ss:ff past one hour) on the project's frame grid */
export function timecode(t: number, fps: number): string {
  const rate = Math.max(1, Math.round(fps));
  const frames = Math.max(0, Math.round(t * fps));
  const secs = Math.floor(frames / fps + 1e-6);
  const ff = Math.min(rate - 1, Math.max(0, frames - Math.round(secs * fps)));
  const h = Math.floor(secs / 3600);
  const m = Math.floor(secs / 60) % 60;
  const s = secs % 60;
  return `${h ? h + ':' : ''}${pad(m)}:${pad(s)}:${pad(ff)}`;
}

/** 1:05 style */
export function clock(t: number): string {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const s = Math.round(t);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
}

/**
 * Why YouTube would not show chapters starting at these times in a video of this length, in
 * plain words; null when it will.
 */
export function chapterProblem(starts: number[], length: number): string | null {
  // the description holds whole seconds
  const at = starts.map(Math.round);
  if (at.length < 3) return 'YouTube only shows chapters when there are at least three.';
  const short = at.filter((t, i) => (at[i + 1] ?? Math.round(length)) - t < 10);
  if (!short.length) return null;
  const which = short.length === 1 ? `The one at ${clock(short[0])} is` : `${short.length} of them (the first at ${clock(short[0])}) are`;
  return `YouTube only shows chapters when each is at least 10 seconds long. ${which} shorter.`;
}

/** short duration for badges: 4.2s, 1:05 */
export function shortDuration(t: number): string {
  return t < 10 ? `${(Math.round(t * 10) / 10).toFixed(1)}s` : clock(t);
}

export function seconds(t: number, digits = 2): string {
  return `${Number(t.toFixed(digits))} s`;
}

/** accepts 12.5 | 1:02 | 1:02.5 | 00:01:02:15 (the last with frames) */
export function parseTime(text: string, fps: number): number | null {
  const s = text.trim().replace(',', '.').replace(/s$/i, '').trim();
  if (!s) return null;
  const parts = s.split(':').map((p) => p.trim());
  if (parts.some((p) => p === '' || !Number.isFinite(Number(p)) || Number(p) < 0)) return null;
  const n = parts.map(Number);
  if (n.length === 1) return n[0];
  if (n.length === 2) return n[0] * 60 + n[1];
  if (n.length === 3) return n[0] * 60 + n[1] + n[2] / fps;
  if (n.length === 4) return n[0] * 3600 + n[1] * 60 + n[2] + n[3] / fps;
  return null;
}

export function fileSize(bytes: number | null | undefined): string {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = bytes;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < units.length - 1);
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function baseName(name: string): string {
  return name.replace(/\.[a-z0-9]{1,5}$/i, '');
}

export function plural(n: number, word: string, many = word + 's'): string {
  return `${n} ${n === 1 ? word : many}`;
}

export function aspectName(w: number, h: number): string {
  const r = w / h;
  const known: [number, string][] = [
    [16 / 9, '16:9'], [9 / 16, '9:16'], [1, '1:1'], [4 / 5, '4:5'], [4 / 3, '4:3'], [3 / 4, '3:4'], [21 / 9, '21:9'],
  ];
  const hit = known.find(([v]) => Math.abs(v - r) < 0.012);
  return hit ? hit[1] : `${r.toFixed(2)}:1`;
}
