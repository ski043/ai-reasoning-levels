import { commit, getProject, notify } from '../../state/store';
import * as ops from '../../edit/ops';
import { readSubtitles, toSrt, toTranscript, toVtt } from '../../edit/srt';
import { confirm, toast } from '../../ui';

export type SubtitleFormat = 'srt' | 'vtt' | 'txt';
const WRITE = { srt: { write: toSrt, type: 'application/x-subrip' }, vtt: { write: toVtt, type: 'text/vtt' }, txt: { write: toTranscript, type: 'text/plain' } } as const;

export function exportCaptions(format: SubtitleFormat): void {
  const p = getProject(), { write, type } = WRITE[format];
  if (!p) return;
  const url = URL.createObjectURL(new Blob([write(ops.captionsOf(p))], { type: `${type};charset=utf-8` })), a = document.createElement('a');
  a.href = url;
  a.download = `${(p.name || 'Untitled').replace(/[\\/:*?"<>|]/g, ' ').trim()}.${format}`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Reads one subtitle file. When there are captions already, people decide what happens with them. */
export async function importCaptions(file: File): Promise<void> {
  const cues = await readSubtitles(file), p = getProject();
  if (!cues.length) { notify({ kind: 'error', text: `${file.name} has no subtitles in it. Use an .srt or .vtt file.` }); return; }
  const there = p ? ops.captionsOf(p).length : 0;
  const replace = there > 0 && await confirm({ title: 'Replace the captions that are there?', detail: `${file.name} has ${cues.length} captions, the video has ${there}.`, action: 'Replace them', cancel: 'Keep both' });
  if (commit('Import captions', (now, ctx) => ops.addCaptions(now, ctx, cues, { replace }))) toast({ title: `${cues.length} ${cues.length === 1 ? 'caption' : 'captions'} imported`, tone: 'success' });
}
