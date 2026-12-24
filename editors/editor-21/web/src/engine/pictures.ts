// Supplies the compositor with textures: decoded video frames and still images.

import type { MediaLayer, MediaMap } from '../../../shared/evaluate.ts';
import type { Renderer, SourceTexture } from '../../../shared/renderer.ts';
import { FrameDecoder } from './decoder.ts';
import { proxyFor } from './proxy.ts';

interface Video {
  decoder: FrameDecoder;
  mediaId: string;
  texture: WebGLTexture;
  width: number;
  height: number;
  shown: number;
  used: number;
}

interface Still {
  texture: WebGLTexture;
  width: number;
  height: number;
  ready: boolean;
}

export class Pictures {
  private videos = new Map<string, Video>();
  private stills = new Map<string, Still>();
  private renderer: Renderer;
  private gl: WebGL2RenderingContext;
  private redraw: () => void;
  private tick = 0;

  constructor(renderer: Renderer, gl: WebGL2RenderingContext, redraw: () => void) {
    this.renderer = renderer;
    this.gl = gl;
    this.redraw = redraw;
  }

  private video(layer: MediaLayer): Video {
    let v = this.videos.get(layer.key);
    if (v && v.mediaId !== layer.mediaId) {
      this.drop(layer.key, v);
      v = undefined;
    }
    if (!v) {
      v = {
        decoder: new FrameDecoder(proxyFor(layer.mediaId), this.redraw),
        mediaId: layer.mediaId,
        texture: this.renderer.createTexture(),
        width: 0,
        height: 0,
        shown: -1,
        used: 0,
      };
      this.videos.set(layer.key, v);
    }
    v.used = this.tick;
    return v;
  }

  private drop(key: string, v: Video): void {
    v.decoder.close();
    this.gl.deleteTexture(v.texture);
    this.videos.delete(key);
  }

  private still(mediaId: string): Still {
    let s = this.stills.get(mediaId);
    if (!s) {
      const entry: Still = { texture: this.renderer.createTexture(), width: 0, height: 0, ready: false };
      this.stills.set(mediaId, entry);
      const load = async (attempt: number): Promise<void> => {
        try {
          const res = await fetch(`/api/media/${mediaId}/preview`);
          if (!res.ok) throw new Error();
          const bitmap = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none' });
          this.renderer.upload(entry.texture, bitmap, true);
          entry.width = bitmap.width;
          entry.height = bitmap.height;
          entry.ready = true;
          bitmap.close();
          this.redraw();
        } catch {
          if (attempt < 40) setTimeout(() => void load(attempt + 1), 500);
        }
      };
      void load(0);
      s = entry;
    }
    return s;
  }

  /**
   * Start a frame. Returns the textures to draw now and whether every one is the exact frame.
   * A video that is still seeking keeps showing its previous picture.
   */
  prepare(layers: MediaLayer[], media: MediaMap, backwards: (key: string) => boolean): { textures: Map<MediaLayer, SourceTexture>; exact: boolean } {
    this.tick++;
    const textures = new Map<MediaLayer, SourceTexture>();
    let exact = true;
    for (const layer of layers) {
      const m = media.get(layer.mediaId);
      if (!m) continue;
      if (m.type === 'image') {
        const s = this.still(layer.mediaId);
        if (s.ready) textures.set(layer, s);
        else exact = false;
        continue;
      }
      const v = this.video(layer);
      const frame = v.decoder.get(layer.frame, backwards(layer.key));
      let index = layer.frame;
      let picture = frame;
      if (!picture) {
        exact = false;
        // Nothing to show yet at all: the closest frame is better than black.
        if (v.shown < 0) {
          const near = v.decoder.nearest(layer.frame);
          if (near) (picture = near.frame), (index = near.index);
        }
      }
      if (picture && v.shown !== index) {
        this.renderer.upload(v.texture, picture);
        v.width = 'displayWidth' in picture ? picture.displayWidth : picture.width;
        v.height = 'displayHeight' in picture ? picture.displayHeight : picture.height;
        v.shown = index;
      }
      if (v.shown >= 0) textures.set(layer, { texture: v.texture, width: v.width, height: v.height });
    }
    return { textures, exact };
  }

  /** Get decoders going for what comes next, so cuts play without a stall. */
  warm(layers: MediaLayer[], media: MediaMap): void {
    for (const layer of layers) {
      const m = media.get(layer.mediaId);
      if (!m) continue;
      if (m.type === 'image') this.still(layer.mediaId);
      else if (!this.videos.has(layer.key) || this.videos.get(layer.key)!.used < this.tick - 2) {
        this.video(layer).decoder.get(layer.frame);
      }
    }
  }

  /** Release decoders that have not been used for a while. */
  sweep(): void {
    if (this.videos.size <= 3) return;
    const idle = [...this.videos].filter(([, v]) => v.used < this.tick - 30).sort((a, b) => a[1].used - b[1].used);
    for (const [key, v] of idle.slice(0, this.videos.size - 3)) this.drop(key, v);
  }

  forget(mediaIds: Set<string>): void {
    for (const [key, v] of this.videos) if (!mediaIds.has(v.mediaId)) this.drop(key, v);
  }

  dispose(): void {
    for (const [key, v] of this.videos) this.drop(key, v);
    for (const s of this.stills.values()) this.gl.deleteTexture(s.texture);
    this.stills.clear();
  }
}
