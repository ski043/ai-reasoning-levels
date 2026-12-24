// Starting exports, and what goes with a finished one.
import type { ExportJob, ExportOptions } from '@shared/types';
import { youtubeChapters, type Chapters } from '../../edit/srt';
import { api } from '../../state/api';
import { flushSave } from '../../state/save';
import { getProject, putExport } from '../../state/store';
import { noteStarted } from './mine';

/** Exports the project as it is on screen. Rejects with a message for people. */
export async function startExport(options: ExportOptions): Promise<ExportJob> {
  const id = getProject()?.id;
  if (!id) throw new Error('There is no project open.');
  await flushSave();
  const job = await api.startExport(id, options);
  noteStarted(job.id);
  putExport(job);
  return job;
}

export const exportName = (j: Pick<ExportJob, 'options' | 'name'>): string => j.options.name || j.name || 'Untitled';
export const formatOf = (j: Pick<ExportJob, 'options'>): NonNullable<ExportOptions['format']> => j.options.format ?? 'mp4';
/** Chapters as they were when the export began, for the description on YouTube. */
export const chaptersOf = (j: Pick<ExportJob, 'chapters' | 'duration'>): Chapters => youtubeChapters({ markers: j.chapters.map((c, i) => ({ id: String(i), t: c.t, name: c.name, chapter: true })) }, j.duration);

/** Without signs that file systems do not take. */
export const safeName = (name: string): string => name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '') || 'Untitled';

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** The picture a video element shows right now, in full size. */
export function videoPicture(video: HTMLVideoElement): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext('2d')?.drawImage(video, 0, 0);
  return new Promise((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(new Error('The picture could not be saved.'))), 'image/png'));
}
