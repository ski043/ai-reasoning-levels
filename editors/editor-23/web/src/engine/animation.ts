// Transparent video (GIF, APNG, WebM with alpha) is shown from the original file, because the
// preview copy is H.264 and has no alpha channel. The export does the same
// (server/render/sources.ts). WebM plays in a video element; the animated pictures are
// decoded here, frame by frame, the way ffmpeg puts them on the frame grid.

export type Transparency = 'animation' | 'webm' | null;

/** memory for the frames of one animation; larger ones are kept at a smaller size */
const BUDGET = 192 * 1024 * 1024;

const contains = (data: Uint8Array, bytes: number[]) =>
  data.some((_, i) => bytes.every((b, j) => data[i + j] === b));

/** which kind of transparent video a file is, from its first bytes */
export function sniffTransparency(head: Uint8Array): Transparency {
  if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return 'animation';
  // a PNG with an animation control chunk
  if (head[0] === 0x89 && head[1] === 0x50) return contains(head, [0x61, 0x63, 0x54, 0x4c]) ? 'animation' : null;
  // Matroska: the AlphaMode element with value 1
  if (head[0] === 0x1a && head[1] === 0x45) return contains(head, [0x53, 0xc0, 0x81, 0x01]) ? 'webm' : null;
  return null;
}

export class Animation {
  /** the browser cannot decode it */
  failed = false;
  done = false;
  /** start of each frame in seconds */
  private starts: number[] = [];
  private frames: ImageBitmap[] = [];
  private closed = false;

  constructor(url: string, changed: () => void) {
    this.load(url)
      .catch(() => (this.failed = !this.frames.length))
      .finally(() => {
        this.done = true;
        if (!this.closed) changed();
      });
  }

  private async load(url: string): Promise<void> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.arrayBuffer();
    const type = new Uint8Array(data, 0, 1)[0] === 0x47 ? 'image/gif' : 'image/png';
    const decoder = new ImageDecoder({ data, type, preferAnimation: true });
    try {
      await decoder.tracks.ready;
      await decoder.completed;
      const count = decoder.tracks.selectedTrack?.frameCount ?? 1;
      let time = 0, scale = 1;
      for (let i = 0; i < count && !this.closed; i++) {
        const { image } = await decoder.decode({ frameIndex: i });
        const w = image.displayWidth, h = image.displayHeight;
        if (i === 0) scale = Math.min(1, Math.sqrt(BUDGET / (count * w * h * 4)));
        const bitmap = await createImageBitmap(image, scale < 1
          ? { resizeWidth: Math.max(1, Math.round(w * scale)), resizeHeight: Math.max(1, Math.round(h * scale)), resizeQuality: 'high' }
          : {});
        // a delay of 10 ms or less means a tenth of a second, as in browsers and ffmpeg
        const length = image.duration ?? 100_000;
        image.close();
        if (this.closed) return bitmap.close();
        this.starts.push(time / 1e6);
        time += length <= 10_000 ? 100_000 : length;
        this.frames.push(bitmap);
      }
    } finally {
      decoder.close();
    }
  }

  /** the picture at frame `n` of a grid of `fps`: the last one that starts by then */
  at(n: number, fps: number): { picture: ImageBitmap; index: number } | null {
    if (!this.frames.length) return null;
    let index = 0;
    while (index + 1 < this.frames.length && Math.round(this.starts[index + 1] * fps) <= n) index++;
    return { picture: this.frames[index], index };
  }

  close() {
    this.closed = true;
    for (const f of this.frames) f.close();
    this.frames = [];
  }
}
