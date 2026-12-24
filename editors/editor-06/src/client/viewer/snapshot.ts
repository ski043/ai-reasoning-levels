// Taking the present picture out of the video: as a file, for the thumbnail, or as a new picture in the library.
import { create } from 'zustand';
import { frameToTime } from '@shared/timing';
import type { Project } from '@shared/types';
import { formatTimecode } from '../ui';
import { grabFrame } from '../engine';
import { player } from '../engine/player';
import { api, messageOf } from '../state/api';
import { flushSave } from '../state/save';
import { addMediaItem, getProject, notify, useEditor } from '../state/store';
import { shownFrame } from './seen';

export const useSnapshot = create<{ busy: boolean }>()(() => ({ busy: false }));

/** The finished picture in the size of the project. The server draws it with the export renderer; without it, the preview has to do. */
async function picture(p: Project): Promise<Blob> {
  const frame = shownFrame(p);
  await flushSave();
  if (useEditor.getState().save.state === 'saved') {
    try { return await api.frame(p.id, frameToTime(frame, p.fps), p.height); } catch { /* the preview shows the same picture */ }
  }
  return grabFrame();
}
/** "Trip to Oslo 1.05.12.png": colons are not allowed in file names everywhere. */
function fileName(p: Project): string {
  const at = formatTimecode(shownFrame(p), p.fps).replace(/^(00:)+/, '').replaceAll(':', '.');
  return `${p.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Frame'} ${at}.png`;
}

async function take(what: string, use: (blob: Blob, name: string) => Promise<void> | void): Promise<void> {
  const p = getProject();
  if (!p || useSnapshot.getState().busy) return;
  player.pause();
  useSnapshot.setState({ busy: true });
  try { const name = fileName(p); await use(await picture(p), name); } catch (e) { notify({ kind: 'error', key: 'snapshot', text: `${what} ${messageOf(e)}` }); } finally { useSnapshot.setState({ busy: false }); }
}

export const downloadFrame = (): Promise<void> => take('The picture could not be saved.', (blob, name) => {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
});

export const frameToLibrary = (): Promise<void> => take('The picture could not be added.', async (blob, name) => {
  const item = await api.upload(new File([blob], name, { type: 'image/png' }), { name, project: getProject()?.id });
  addMediaItem(item);
  notify({ kind: 'info', key: 'snapshot', text: 'The picture is in your library.', action: { label: 'Show it', run: () => window.dispatchEvent(new CustomEvent('rushes:reveal-media', { detail: { id: item.id } })) } });
});

export const canCopyFrame = (): boolean => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
export const copyFrame = (): Promise<void> => take('The picture could not be copied.', async (blob) => {
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  notify({ kind: 'info', key: 'snapshot', text: 'The picture is copied.' });
});
