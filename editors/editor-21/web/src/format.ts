// Times and sizes as people read them.

export function timecode(t: number, fps: number): string {
  const f = Math.round(t * fps);
  const rate = Math.round(fps);
  const frames = f % rate;
  const seconds = Math.floor(f / rate);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${h ? `${h}:` : ''}${two(m)}:${two(s)}:${two(frames)}`;
}

export function clock(t: number): string {
  const s = Math.floor(t + 1e-6);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const two = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}

export function seconds(t: number): string {
  return t < 60 ? `${t.toFixed(1)}s` : clock(t);
}

export function bytes(n: number): string {
  if (n < 1e6) return `${Math.max(1, Math.round(n / 1e3))} KB`;
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
  return `${(n / 1e9).toFixed(2)} GB`;
}
