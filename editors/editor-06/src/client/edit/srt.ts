// Subtitle files, transcripts and YouTube chapters.
import { withIntro } from '@shared/chapters';
import { spoken, toSrt, toVtt } from '@shared/subtitles';
import type { Project, Title } from '@shared/types';
import type { Cue } from './titles';

/** Written by the same code that writes the captions of a finished export. */
export { toSrt, toVtt };

const TIME = String.raw`(?:(\d{1,3}):)?(\d{1,2}):(\d{1,2})(?:[.,:](\d{1,3}))?`;
const TIMES = new RegExp(`${TIME}\\s*-+>\\s*${TIME}`);

const seconds = (h: string | undefined, m: string, s: string, f: string | undefined) =>
  Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s) + (f ? Number(f.padEnd(3, '0')) / 1000 : 0);

// ---------------------------------------------------------------- reading files

/** Share of zero bytes at every second place that only plain letters in UTF-16 have. */
const WIDE = 0.4;

/** UTF-16 without a mark at its start gives itself away by the zeros in it. */
function wideness(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  const part = bytes.subarray(0, 2000), zeros = [0, 0];
  part.forEach((b, i) => { if (!b) zeros[i % 2]++; });
  const [first, second] = zeros.map((n) => n / (part.length / 2));
  return second > WIDE && first < WIDE / 2 ? 'utf-16le' : first > WIDE && second < WIDE / 2 ? 'utf-16be' : null;
}

/**
 * The text of a file whatever it was saved with: UTF-8, UTF-16, or what older programs on Windows write. A damaged letter
 * in a file that is UTF-8 otherwise does not spoil the rest.
 */
export function decodeText(bytes: Uint8Array): string {
  const [a, b] = bytes, wide = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : wideness(bytes);
  if (wide) return new TextDecoder(wide).decode(bytes);
  const text = new TextDecoder().decode(bytes), broken = text.match(/\uFFFD/g)?.length ?? 0;
  if (!broken || (text.match(/[^\0-\x7F\uFFFD]/gu)?.length ?? 0) > broken) return text;
  return new TextDecoder('windows-1252').decode(bytes);
}

/** The subtitles of a file somebody picked; empty when there are none in it. */
export const readSubtitles = async (file: Blob): Promise<Cue[]> => parseSubtitles(decodeText(new Uint8Array(await file.arrayBuffer())));

/** What has a name of its own. The names of the letters with accents and of the signs 160 to 255 follow in order. */
const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", hellip: '…', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  lsaquo: '‹', rsaquo: '›', bull: '•', euro: '€', trade: '™', OElig: 'Œ', oelig: 'œ', Scaron: 'Š', scaron: 'š', Yuml: 'Ÿ', ensp: ' ', emsp: ' ', thinsp: ' ', lrm: '', rlm: '', zwj: '\u200D', zwnj: '\u200C',
  ...Object.fromEntries(('nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest '
    + 'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig '
    + 'agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml')
    .split(' ').map((name, i) => [name, i ? String.fromCharCode(160 + i) : ' '])),
};
const letter = (code: number) => (code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '\uFFFD');
const entity = (all: string, name: string) => (name[0] !== '#' ? ENTITIES[name] ?? all : letter(/^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))));

/** The tags both formats know: styles, who speaks, languages, readings above words, and the moments of single words. Any other "<" is text. */
const TAGS = /<\/?(?:(?:i|b|u|s|c|ruby|rt)(?:\.[^\s<>]*)?|(?:v|lang|font)(?:[.\s][^<>]*)?)\s*>|<(?:\d+:)?\d{1,2}:\d{2}[.,]\d{1,3}>/gi;

/** Without styling tags, speaker tags and position marks. */
const plain = (line: string) => line.replace(/<br\s*\/?>/gi, '\n').replace(TAGS, '').replace(/\{\\[^}]*\}/g, '').replace(/&(#\d+|#x[\da-f]+|\w+);/gi, entity).trim();

/**
 * Reads .srt and .vtt. Tolerant: missing numbers, missing blank lines, dots or commas, Windows line ends, a BOM and
 * times out of order are all fine. Lines that are not subtitles are skipped.
 */
export function parseSubtitles(file: string): Cue[] {
  const lines = file.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const cues: Cue[] = [];
  let text: string[] | null = null;
  for (let i = 0; i < lines.length; i++) {
    const m = TIMES.exec(lines[i]);
    if (m) {
      cues.push({ start: seconds(m[1], m[2], m[3], m[4]), end: seconds(m[5], m[6], m[7], m[8]), text: '' });
      text = [];
      continue;
    }
    if (!text) continue;
    const line = lines[i].trim();
    // A cue ends at a blank line, or at the number right before the next times.
    if (!line || (/^\d+$/.test(line) && TIMES.test(lines[i + 1] ?? ''))) { if (text.length || line) { cues[cues.length - 1].text = text.join('\n'); text = null; } continue; }
    const words = plain(line);
    if (words) { text.push(words); cues[cues.length - 1].text = text.join('\n'); }
  }
  return cues.filter((c) => c.text && c.end > c.start).sort((a, b) => a.start - b.start);
}

/** The words of all captions as running text; a pause of `pause` seconds starts a new paragraph. */
export function toTranscript(cues: readonly (Cue | Title)[], pause = 2): string {
  let out = '', end = 0;
  for (const c of spoken(cues)) {
    out += (out ? (c.start - end >= pause ? '\n\n' : ' ') : '') + c.text.trim().replace(/\s+/g, ' ');
    end = c.end;
  }
  return out;
}

// ---------------------------------------------------------------- YouTube chapters

const pad = (n: number) => String(n).padStart(2, '0');
/** 0:00, 12:34 or 1:02:03, as YouTube reads it. */
export const chapterTime = (t: number): string => {
  const s = Math.floor(t + 1e-3), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
  return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`;
};

export interface Chapters {
  /** To paste into the video's description. */
  text: string;
  /** `id`: the marker. The beginning gets a chapter of its own when no marker stands there. */
  list: { t: number; name: string; id?: string }[];
  /** What YouTube would not accept, in words for people. Empty when all is well. */
  problems: string[];
}

/** YouTube wants the first chapter at 0:00, at least three of them, and each at least ten seconds long. */
export function youtubeChapters(p: Pick<Project, 'markers'>, duration: number): Chapters {
  const list: Chapters['list'] = withIntro((p.markers ?? []).filter((m) => m.chapter && m.t < Math.max(duration, 0.001)).sort((a, b) => a.t - b.t).map((m) => ({ t: m.t, name: m.name.trim() || 'Chapter', id: m.id })));
  if (!list.length) return { text: '', list, problems: ['There are no chapters yet. Add markers and turn on “Chapter” for them.'] };
  const problems: string[] = [];
  if (list.length < 3) problems.push(`YouTube needs at least 3 chapters, there ${list.length === 1 ? 'is' : 'are'} ${list.length}.`);
  list.forEach((c, i) => {
    const length = Math.floor(list[i + 1]?.t ?? duration) - Math.floor(c.t);
    if (length < 10) problems.push(`“${c.name}” at ${chapterTime(c.t)} is only ${Math.max(0, length)} seconds long. YouTube needs at least 10.`);
  });
  return { text: list.map((c) => `${chapterTime(c.t)} ${c.name}`).join('\n'), list, problems };
}
