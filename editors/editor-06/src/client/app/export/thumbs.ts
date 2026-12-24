// A small picture of each finished video for lists. The browser reads it from the file itself, one after the other, and
// it is kept until the page is closed.
import { useEffect, useState } from 'react';
import type { ExportJob } from '@shared/types';
import { urls } from '../../state/api';
import { tellingTime } from '../frames';
import { isSound } from './form';
import { formatOf } from './start';

/** Twice as large as in the lists, for screens with fine pixels. */
const HEIGHT = 72, PATIENCE = 15_000;
const known = new Map<string, Promise<string | null>>();
let last: Promise<unknown> = Promise.resolve();

function draw(source: HTMLVideoElement | HTMLImageElement, width: number, height: number): string | null {
  const canvas = document.createElement('canvas'), scale = HEIGHT / height;
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = HEIGHT;
  canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}
function read(job: ExportJob): Promise<string | null> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const end = (picture: string | null) => { clearTimeout(timer); video.removeAttribute('src'); video.load(); resolve(picture); };
    const timer = setTimeout(() => end(null), PATIENCE);
    video.muted = true;
    video.preload = 'auto';
    video.onloadedmetadata = () => { video.currentTime = Math.min(tellingTime(job.duration), Math.max(0, job.duration - 0.1)); };
    video.onseeked = () => end(video.videoWidth ? draw(video, video.videoWidth, video.videoHeight) : null);
    video.onerror = () => end(null);
    video.src = urls.exportFile(job.id);
  });
}
/** The first picture of a GIF; a list in which things move would be restless. */
async function still(job: ExportJob): Promise<string | null> {
  const img = new Image();
  img.src = urls.exportFile(job.id);
  try { await img.decode(); return draw(img, img.naturalWidth, img.naturalHeight); } catch { return null; }
}
function pictureOf(job: ExportJob): Promise<string | null> {
  const format = formatOf(job);
  if (job.status !== 'done' || isSound(format)) return Promise.resolve(null);
  let picture = known.get(job.id);
  if (!picture) { picture = last.then(() => (format === 'gif' ? still(job) : read(job))); last = picture; known.set(job.id, picture); }
  return picture;
}

/** Address of the picture, or null while there is none. */
export function useThumb(job: ExportJob): string | null {
  const [found, setFound] = useState<{ id: string; src: string | null } | null>(null);
  useEffect(() => {
    let current = true;
    if (job.status === 'done') void pictureOf(job).then((src) => { if (current) setFound({ id: job.id, src }); });
    return () => { current = false; };
    // The file of a finished export never changes.
  }, [job.id, job.status]);
  return found?.id === job.id ? found.src : null;
}
