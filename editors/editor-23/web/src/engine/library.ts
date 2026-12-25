// What is loaded per media item and shared by every picture source pool: proxy files
// (index and bytes) and still images.
import { api } from '../api.ts';
import type { MediaItem } from '../../../shared/types.ts';
import { ProxyFile } from './proxyFile.ts';
import { Animation, sniffTransparency } from './animation.ts';
import type { Transparency } from './animation.ts';

interface Still {
  bitmap: ImageBitmap | null;
  /** which of the urls the bitmap came from */
  version: string;
  loading: string | null;
  failedAt: number;
  used: number;
}

export interface Picture {
  source: TexImageSource;
  width: number;
  height: number;
  stamp: string;
  /** a video that is transparent in places */
  alpha?: boolean;
}

const IMAGE_BUDGET = 320 * 1024 * 1024;
/** reduced copies of stills that are kept */
const SMALL_COPIES = 48;

/** 'alpha': a video the browser cannot play transparently, shown from the server's copy */
export type VideoKind = Transparency | 'alpha';

export class Library {
  media: Record<string, MediaItem> = {};
  private proxies = new Map<string, ProxyFile>();
  private stills = new Map<string, Still>();
  /** undefined: not looked at yet; 'pending': being looked at */
  private kinds = new Map<string, Transparency | 'pending'>();
  private animations = new Map<string, Animation>();
  private small = new Map<string, OffscreenCanvas>();
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify = () => {
    for (const fn of this.listeners) fn();
  };

  setMedia(media: Record<string, MediaItem>) {
    this.media = media;
    for (const [id, a] of this.animations) {
      if (!media[id]) {
        a.close();
        this.animations.delete(id);
        this.kinds.delete(id);
      }
    }
    for (const [id, p] of this.proxies) {
      if (!media[id]) {
        p.dispose();
        this.proxies.delete(id);
      }
    }
    for (const [key, s] of this.stills) {
      if (!media[key.slice(key.indexOf(':') + 1)]) {
        s.bitmap?.close();
        this.stills.delete(key);
      }
    }
  }

  /** how a video is transparent; undefined until the start of its file has been read */
  transparency(mediaId: string): VideoKind | undefined {
    const item = this.media[mediaId];
    // the server says so for formats it has made a transparent copy of
    if (item?.type === 'video' && item.hasAlpha) return 'alpha';
    const known = this.kinds.get(mediaId);
    if (known !== undefined) return known === 'pending' ? undefined : known;
    this.kinds.set(mediaId, 'pending');
    void this.sniff(mediaId);
    return undefined;
  }

  private async sniff(mediaId: string) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(api.mediaUrl(mediaId, 'file'), { headers: { range: 'bytes=0-262143' } });
        if (!res.ok) throw new Error(`${res.status}`);
        this.kinds.set(mediaId, sniffTransparency(new Uint8Array(await res.arrayBuffer())));
        return this.notify();
      } catch {
        await new Promise((r) => setTimeout(r, 300 * 3 ** attempt));
      }
    }
    this.kinds.set(mediaId, null);
    this.notify();
  }

  /** the decoded frames of a transparent animated picture */
  animation(mediaId: string): Animation {
    let a = this.animations.get(mediaId);
    if (!a) {
      a = new Animation(api.mediaUrl(mediaId, 'file'), this.notify);
      this.animations.set(mediaId, a);
    }
    return a;
  }

  /** the proxy to decode from, or null when the original has to be used */
  proxy(mediaId: string): ProxyFile | null {
    const item = this.media[mediaId];
    if (!item || typeof VideoDecoder === 'undefined') return null;
    if (!(item.proxy || item.status === 'ready')) return null;
    let p = this.proxies.get(mediaId);
    if (!p) {
      p = new ProxyFile(mediaId, this.notify);
      this.proxies.set(mediaId, p);
    } else if (p.state === 'missing' && performance.now() > p.retryAt) {
      void p.open();
    }
    // while a missing index is asked for again, stay on the fallback
    return p.state === 'ready' || (p.state === 'loading' && !p.retryAt) ? p : null;
  }

  /** a still image; `thumb` is the poster, used for videos the browser cannot play */
  still(mediaId: string, thumb = false): { picture: Picture | null; failed: boolean } {
    const item = this.media[mediaId];
    if (!item) return { picture: null, failed: true };
    const key = `${thumb ? 't' : 'i'}:${mediaId}`;
    let s = this.stills.get(key);
    if (!s) {
      s = { bitmap: null, version: '', loading: null, failedAt: 0, used: 0 };
      this.stills.set(key, s);
    }
    s.used = performance.now();
    const processed = !!item.proxy || item.status === 'ready';
    const version = thumb ? `thumb:${item.status}` : processed ? 'proxy' : 'file';
    if (s.version !== version && s.loading !== version && (!s.failedAt || performance.now() - s.failedAt > 2000)) {
      const urls = thumb
        ? [api.mediaUrl(mediaId, 'thumbnail')]
        : [api.mediaUrl(mediaId, processed ? 'proxy' : 'file'), api.mediaUrl(mediaId, processed ? 'file' : 'thumbnail')];
      s.loading = version;
      void this.load(key, s, version, urls);
    }
    const picture = s.bitmap
      ? { source: s.bitmap, width: s.bitmap.width, height: s.bitmap.height, stamp: `${key}:${s.version}` }
      : null;
    return { picture, failed: !s.bitmap && s.failedAt > 0 && !s.loading };
  }

  /**
   * A still that is shown much smaller than it is (a logo in a corner, a large photo in a
   * small preview) is halved until it is close: sampled directly it would alias, which the
   * export's scaler does not. `shownWidth` is the width of the whole picture on screen.
   */
  smaller(picture: Picture, shownWidth: number): Picture {
    const halvings = Math.floor(Math.log2(picture.width / Math.max(1, shownWidth)));
    if (!(halvings >= 1) || typeof OffscreenCanvas === 'undefined') return picture;
    const stamp = `${picture.stamp}:${halvings}`;
    let canvas = this.small.get(stamp);
    if (canvas) this.small.delete(stamp);
    else {
      let from = picture.source as CanvasImageSource;
      let width = picture.width, height = picture.height;
      for (let i = 0; i < halvings; i++) {
        width = Math.max(1, Math.round(width / 2));
        height = Math.max(1, Math.round(height / 2));
        const half = new OffscreenCanvas(width, height);
        half.getContext('2d')!.drawImage(from, 0, 0, width, height);
        from = canvas = half;
      }
    }
    // the one used last goes to the back of the queue
    this.small.set(stamp, canvas!);
    if (this.small.size > SMALL_COPIES) this.small.delete(this.small.keys().next().value!);
    return { source: canvas!, width: canvas!.width, height: canvas!.height, stamp };
  }

  private async load(key: string, s: Still, version: string, urls: string[]) {
    for (const url of urls) {
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        // premultiplied (the default), as the compositor expects
        const bitmap = await createImageBitmap(await res.blob());
        if (this.stills.get(key) !== s) return bitmap.close();
        s.bitmap?.close();
        s.bitmap = bitmap;
        s.version = version;
        s.loading = null;
        s.failedAt = 0;
        this.trim(key);
        this.notify();
        return;
      } catch {
        /* try the next source */
      }
    }
    s.loading = null;
    s.failedAt = performance.now();
    this.notify();
  }

  private trim(keepKey: string) {
    const size = (s: Still) => (s.bitmap ? s.bitmap.width * s.bitmap.height * 4 : 0);
    let total = [...this.stills.values()].reduce((n, s) => n + size(s), 0);
    const old = [...this.stills].filter(([k]) => k !== keepKey).sort((a, b) => a[1].used - b[1].used);
    for (const [k, s] of old) {
      // never drop something that was on screen a moment ago
      if (total <= IMAGE_BUDGET || performance.now() - s.used < 2000) break;
      total -= size(s);
      s.bitmap?.close();
      this.stills.delete(k);
    }
  }

  dispose() {
    for (const p of this.proxies.values()) p.dispose();
    this.proxies.clear();
    for (const a of this.animations.values()) a.close();
    this.animations.clear();
    for (const s of this.stills.values()) s.bitmap?.close();
    this.small.clear();
    this.stills.clear();
    this.listeners.clear();
  }
}
