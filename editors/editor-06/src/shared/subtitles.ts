// Writes subtitle files. The editor uses it for the captions of a project, the server for those of a finished export.

/** One subtitle. Times in seconds. */
export interface Subtitle { start: number; end: number; text: string }

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

function clock(t: number, comma: ',' | '.'): string {
  const ms = Math.max(0, Math.round(t * 1000));
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)}${comma}${pad(ms % 1000, 3)}`;
}

/** Those that say something, in order. */
export const spoken = <T extends Subtitle>(cues: readonly T[]): T[] => cues.filter((c) => c.text.trim() && c.end > c.start).sort((a, b) => a.start - b.start);
/** Blank lines would end a cue. */
const body = (text: string) => text.trim().split(/\s*\n\s*/).join('\n');

export const toSrt = (cues: readonly Subtitle[]): string =>
  spoken(cues).map((c, i) => `${i + 1}\n${clock(c.start, ',')} --> ${clock(c.end, ',')}\n${body(c.text)}\n`).join('\n');

export const toVtt = (cues: readonly Subtitle[]): string =>
  ['WEBVTT\n', ...spoken(cues).map((c) => `${clock(c.start, '.')} --> ${clock(c.end, '.')}\n${body(c.text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n`)].join('\n');
