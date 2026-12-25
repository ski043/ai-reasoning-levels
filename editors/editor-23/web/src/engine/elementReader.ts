// The other picture source: a muted <video> element. It reads the original file while the
// preview proxy is not ready or when WebCodecs cannot decode it, and it shows transparent
// video (the original WebM, or the server's copy of formats no browser plays).
import { api } from '../api.ts';

export class ElementReader {
  readonly mediaId: string;
  readonly url: string;
  key = '';
  used = 0;
  /** the browser cannot play this file */
  failed = false;
  private video: HTMLVideoElement;
  private target = 0;
  /** the time last seeked to; a browser may land elsewhere, and asking again would not help */
  private asked = -1;
  private tolerance = 0.02;
  private moving = false;
  private version = 0;
  private closed = false;

  constructor(mediaId: string, changed: () => void, url = api.mediaUrl(mediaId, 'file')) {
    this.mediaId = mediaId;
    this.url = url;
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    const bump = () => {
      this.version++;
      if (!this.closed) changed();
    };
    v.addEventListener('loadeddata', () => {
      this.target = this.within(this.target);
      this.settle();
      bump();
    });
    v.addEventListener('seeked', () => {
      // the pointer may have moved on while this seek ran
      if (!this.moving) this.settle();
      bump();
    });
    v.addEventListener('error', () => {
      if (this.closed) return;
      this.failed = true;
      bump();
    });
    v.src = url;
    this.video = v;
  }

  private go() {
    this.asked = this.target;
    this.video.currentTime = this.target;
  }

  private there(): boolean {
    return Math.abs(this.video.currentTime - this.target) <= this.tolerance || this.asked === this.target;
  }

  private settle() {
    if (!this.there()) this.go();
  }

  /** a seek past the end lands on the end; asking for more would seek for ever */
  private within(time: number): number {
    const d = this.video.duration;
    return Math.max(0, Number.isFinite(d) ? Math.min(Math.max(0, d - 0.001), time) : time);
  }

  /**
   * `time` is the position in the file. `rate` > 0 lets the element play at that speed and
   * only corrects drift; 0 means: stand exactly there.
   */
  aim(time: number, fps: number, rate: number) {
    const v = this.video;
    const end = Number.isFinite(v.duration) ? Math.max(0, v.duration - 0.001) : Infinity;
    this.target = this.within(time);
    this.tolerance = 0.45 / fps;
    this.moving = rate > 0;
    if (this.failed) return;
    if (rate > 0) {
      v.playbackRate = Math.max(0.0625, Math.min(16, rate));
      if (!v.seeking && Math.abs(v.currentTime - this.target) > Math.max(0.2, 0.15 * rate)) v.currentTime = this.target;
      this.asked = -1;
      if (v.paused && this.target < end - 0.05) v.play().catch(() => {});
    } else {
      if (!v.paused) v.pause();
      if (!v.seeking && v.readyState >= 1) this.settle();
    }
  }

  /** keeps a playing element from running on when it is no longer shown */
  rest() {
    if (!this.video.paused) this.video.pause();
  }

  ready(): boolean {
    const v = this.video;
    if (this.failed) return true;
    if (v.readyState < 2 || v.seeking) return false;
    return this.moving || this.there();
  }

  picture(): { source: HTMLVideoElement; width: number; height: number; stamp: string } | null {
    const v = this.video;
    if (this.failed || v.readyState < 2 || !v.videoWidth) return null;
    return { source: v, width: v.videoWidth, height: v.videoHeight, stamp: `e:${this.mediaId}:${v.currentTime.toFixed(4)}:${this.version}` };
  }

  close() {
    this.closed = true;
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }
}
