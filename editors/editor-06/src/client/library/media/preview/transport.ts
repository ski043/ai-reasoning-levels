// Playing one file: by the browser itself where it knows the format, else from what the server prepared.
import { previewSize, segmentCount, segmentFrames } from '@shared/segments';
import { sourceFrameIndex } from '@shared/timing';
import type { MediaItem } from '@shared/types';
import { splitJpeg } from '../../../engine/bitstream';
import { urls } from '../../../state/api';
import { PreparedSound } from '../../common/prepared-sound';

export interface Transport {
  readonly time: number;
  readonly playing: boolean;
  play(): void;
  pause(): void;
  seek(time: number): void;
  close(): void;
}

export function nativeTransport(el: HTMLMediaElement, src: string, onProblem: (e: unknown) => void): Transport {
  el.src = src;
  return {
    get time() { return el.currentTime; },
    get playing() { return !el.paused && !el.ended; },
    play: () => { el.play().catch((e: unknown) => { if (!(e instanceof DOMException && e.name === 'AbortError')) onProblem(e); }); },
    pause: () => el.pause(),
    seek: (t) => { el.currentTime = t; },
    close: () => { el.pause(); el.removeAttribute('src'); el.load(); },
  };
}

const KEPT = 6;
/** Sound from the prepared samples, pictures from the prepared JPEG files, drawn into `canvas`. */
export function preparedTransport(m: MediaItem, canvas: HTMLCanvasElement | null, onProblem: (e: unknown) => void): Transport {
  const sound = new PreparedSound(m), fps = m.previewFps ?? m.fps ?? 30, perSegment = segmentFrames(fps), count = segmentCount(m.duration ?? 0, fps);
  const segments = new Map<number, Promise<Uint8Array[]>>();
  let raf = 0, shown = -1, busy = false, closed = false;
  const segment = (n: number) => {
    let run = segments.get(n);
    if (!run) {
      run = fetch(urls.segment(m.id, 'mjpeg', n)).then(async (r) => { if (!r.ok) throw new Error('The preview of this file is not ready yet.'); return splitJpeg(new Uint8Array(await r.arrayBuffer())); });
      run.catch(() => segments.delete(n));
      segments.set(n, run);
      if (segments.size > KEPT) segments.delete(segments.keys().next().value!);
    }
    return run;
  };
  const draw = async (frame: number) => {
    const n = Math.floor(frame / perSegment), list = await segment(n);
    if (sound.playing && n + 1 < count) void segment(n + 1).catch(() => { /* asked for again when it is needed */ });
    const jpeg = list[Math.min(list.length - 1, frame - n * perSegment)], picture = await createImageBitmap(new Blob([jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }));
    if (!closed && canvas) {
      const { width, height } = previewSize(m.width ?? 16, m.height ?? 9, 'mjpeg');
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      // Files with transparency carry it below the colours.
      canvas.getContext('2d')!.drawImage(picture, 0, 0, picture.width, m.alpha ? picture.height / 2 : picture.height, 0, 0, width, height);
    }
    picture.close();
  };
  const tick = () => {
    raf = requestAnimationFrame(tick);
    const frame = sourceFrameIndex(sound.time, fps);
    if (!canvas || m.type !== 'video' || busy || frame === shown) return;
    shown = frame;
    busy = true;
    draw(frame).catch(onProblem).finally(() => { busy = false; });
  };
  tick();
  return {
    get time() { return sound.time; },
    get playing() { return sound.playing; },
    play: () => { sound.play().catch(onProblem); },
    pause: () => sound.pause(),
    seek: (t) => sound.seek(t),
    close: () => { closed = true; cancelAnimationFrame(raf); sound.close(); },
  };
}
