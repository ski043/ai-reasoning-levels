// What can be chosen for an export, and what people chose last.
import { useMemo, useState } from 'react';
import { YOUTUBE_LOUDNESS } from '@shared/audio';
import { projectDuration } from '@shared/timing';
import type { ExportFormat, ExportOptions } from '@shared/types';
import { playhead } from '../../edit/actions';
import { isEmptyProject } from '../../edit/ops';
import { useProject } from '../../state/hooks';
import { useEditor } from '../../state/store';
import { stored } from '../../ui';
import type { Range } from './checks';
import { gifChoices, sizeChoices, type Quality, type SizeChoice } from './estimate';

export const FORMATS: { value: ExportFormat; label: string; detail: string }[] = [
  { value: 'mp4', label: 'Video', detail: 'MP4' },
  { value: 'mp3', label: 'Sound only', detail: 'MP3, small' },
  { value: 'wav', label: 'Sound only, uncompressed', detail: 'WAV' },
  { value: 'gif', label: 'Moving picture', detail: 'GIF, without sound' },
];
export const isSound = (f: ExportFormat): boolean => f === 'mp3' || f === 'wav';
/** WAV loses nothing, and a GIF has one way to look only. */
export const hasQuality = (f: ExportFormat): boolean => f === 'mp4' || f === 'mp3';
/** Podcast apps agree on this level. */
export const PODCAST_LOUDNESS = -16;
/** Seconds; the server takes no longer ones. */
export const LONGEST_GIF = 60;

interface Choice { format: ExportFormat; size: string; quality: Quality; /** LUFS; null: as it was mixed. */ loudness: number | null }
export type ReadyId = 'youtube' | 'shorts' | 'podcast' | 'draft';
export const READY: { value: ReadyId; label: string; help: string; choice: Choice }[] = [
  { value: 'youtube', label: 'YouTube', help: 'An MP4 in the size of the project, at the loudness YouTube plays.', choice: { format: 'mp4', size: 'project', quality: 'standard', loudness: YOUTUBE_LOUDNESS } },
  { value: 'shorts', label: 'Shorts', help: 'An upright MP4 for Shorts, Reels and TikTok, at the loudness YouTube plays.', choice: { format: 'mp4', size: '1080', quality: 'standard', loudness: YOUTUBE_LOUDNESS } },
  { value: 'podcast', label: 'Podcast', help: 'Only the sound, as an MP3 at the loudness podcast apps expect.', choice: { format: 'mp3', size: 'project', quality: 'standard', loudness: PODCAST_LOUDNESS } },
  { value: 'draft', label: 'Quick look', help: 'A small file that is ready soon, to check the cut or send it around.', choice: { format: 'mp4', size: '720', quality: 'draft', loudness: null } },
];

interface Remembered extends Choice { gif: string; /** The ready choice all this comes from. */ ready: ReadyId | null }
const FIRST: Remembered = { format: 'mp4', size: 'project', quality: 'standard', loudness: null, gif: '480', ready: null };
/** What people chose last holds for the next export too. */
const remembered = stored<Partial<Remembered>>('export', FIRST);

export function useExportForm() {
  const p = useProject(), marked = useEditor((s) => s.range), last: Remembered = { ...FIRST, ...remembered.use() }, { format } = last;
  const [typed, setTyped] = useState<string | null>(null), [part, setPart] = useState<Range | null>(null);
  const length = p ? projectDuration(p) : 0, range = useMemo(() => part && within(part, length), [part, length]) ?? undefined;
  const sizes = useMemo((): SizeChoice[] => (!p ? [] : format === 'gif' ? gifChoices(p) : sizeChoices(p)), [p, format]), wanted = format === 'gif' ? last.gif : last.size;
  const size = sizes.find((s) => s.value === wanted) ?? sizes[0];
  const name = typed ?? p?.name ?? '', plainName = name.trim().replace(/\.(mp4|mp3|wav|gif)$/i, '').trim(), duration = range ? range.end - range.start : length;
  const options: ExportOptions = {
    quality: hasQuality(format) ? last.quality : 'standard', format, ...(size?.height && !isSound(format) ? { height: size.height } : {}), ...(range ? { range } : {}), ...(plainName ? { name: plainName } : {}),
    ...(last.loudness !== null && format !== 'gif' ? { loudness: last.loudness } : {}),
  };
  const choose = (patch: Partial<Remembered>) => remembered.set((v) => ({ ...v, ready: null, ...patch }));
  return {
    empty: !p || isEmptyProject(p) || duration <= 0, tooLong: format === 'gif' && duration > LONGEST_GIF + 0.001, options, name, setName: setTyped, sizes, size, range, length: duration, whole: length,
    format, quality: last.quality, loudness: last.loudness, ready: last.ready, choose,
    chooseSize: (value: string) => choose(format === 'gif' ? { gif: value } : { size: value }),
    chooseReady: (id: ReadyId) => choose({ ...READY.find((r) => r.value === id)!.choice, ready: id }),
    /** The part is only for this window. It begins with the in and out point of the timeline, if there are some. */
    setPart, startPart: () => setPart(marked ?? { start: 0, end: length }),
    /** A short piece from the playhead on. */
    startGif: () => { const from = Math.min(playhead(), Math.max(0, length - GIF_PIECE)); setPart({ start: from, end: Math.min(length, from + GIF_PIECE) }); },
  };
}
export const GIF_PIECE = 10;
export type ExportForm = ReturnType<typeof useExportForm>;

/** The project may have become shorter. */
function within(part: Range, length: number): Range | null {
  const range = { start: Math.max(0, part.start), end: Math.min(length, part.end) };
  return range.end > range.start ? range : null;
}

/** What bringing the sound to a loudness means, in words. `lufs`: undefined while it is measured, null for silence. */
export function loudnessHelp(lufs: number | null | undefined, target: number | null): string {
  if (lufs === undefined) return 'The sound is still being measured.';
  if (lufs === null) return 'The video has no sound.';
  const now = `about ${signed(lufs)} LUFS`;
  if (target === null) return `The sound stays as you hear it, at ${now}. YouTube plays at ${signed(YOUTUBE_LOUDNESS)}.`;
  const by = Math.round(target - lufs);
  if (!by) return `The sound is there already, at ${now}.`;
  return `The sound is at ${now} and gets ${Math.abs(by)} dB ${by > 0 ? 'louder. Loud moments are held back so that nothing distorts.' : 'quieter.'}`;
}
const signed = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(Math.round(v))}`;
