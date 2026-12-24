import { getMediaFileUrl } from '../api';
import type { AudioClip, Clip, MediaItem, OverlayClip, Project, TitleItem } from '../types';
import { getClipDuration } from '../utils/timeline';
import { drawTitleOnCanvas, type TitleBounds } from './titleCanvas';

interface ManagedMediaElement {
  key: string;
  mediaId: string;
  el: HTMLVideoElement | HTMLAudioElement;
  gainNode: GainNode | null;
  sourceNode: MediaElementAudioSourceNode | null;
  lastUsed: number;
}

export class PreviewEngine {
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserData: Uint8Array<ArrayBuffer> | null = null;

  private elements = new Map<string, ManagedMediaElement>();
  private images = new Map<string, HTMLImageElement>();
  private imageLoading = new Set<string>();

  private lastTitleBounds = new Map<string, TitleBounds>();
  private onFrameReady: (() => void) | null = null;

  setOnFrameReady(cb: () => void): void {
    this.onFrameReady = cb;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.audioCtx = new Ctx();
      this.masterGain = this.audioCtx.createGain();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyserData = new Uint8Array(this.analyser.frequencyBinCount) as Uint8Array<ArrayBuffer>;
      this.masterGain.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  resumeAudio(): void {
    this.ensureAudioContext();
  }

  getAudioLevel(): number {
    if (!this.analyser || !this.analyserData) return 0;
    this.analyser.getByteTimeDomainData(this.analyserData);
    let sumSq = 0;
    for (let i = 0; i < this.analyserData.length; i++) {
      const norm = (this.analyserData[i] - 128) / 128;
      sumSq += norm * norm;
    }
    const rms = Math.sqrt(sumSq / this.analyserData.length);
    return Math.min(1, rms * 2.6);
  }

  getTitleBounds(): Map<string, TitleBounds> {
    return this.lastTitleBounds;
  }

  private getOrCreateImage(mediaId: string): HTMLImageElement | null {
    const existing = this.images.get(mediaId);
    if (existing && existing.complete && existing.naturalWidth > 0) {
      return existing;
    }
    if (!this.imageLoading.has(mediaId)) {
      this.imageLoading.add(mediaId);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.images.set(mediaId, img);
        this.imageLoading.delete(mediaId);
        this.onFrameReady?.();
      };
      img.onerror = () => {
        this.imageLoading.delete(mediaId);
      };
      img.src = getMediaFileUrl(mediaId);
      this.images.set(mediaId, img);
    }
    return null;
  }

  private getOrCreateMediaElement(
    key: string,
    mediaId: string,
    kind: 'video' | 'audio',
    connectAudio: boolean
  ): ManagedMediaElement {
    const existing = this.elements.get(key);
    if (existing && existing.mediaId === mediaId) {
      existing.lastUsed = performance.now();
      if (connectAudio && !existing.gainNode && this.audioCtx && this.masterGain) {
        this.attachAudioGraph(existing);
      }
      return existing;
    }

    if (existing) {
      this.disposeElement(existing);
      this.elements.delete(key);
    }

    const el = document.createElement(kind);
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    if (kind === 'video') {
      (el as HTMLVideoElement).playsInline = true;
    }
    el.src = getMediaFileUrl(mediaId);
    el.addEventListener('loadeddata', () => this.onFrameReady?.());
    el.addEventListener('seeked', () => this.onFrameReady?.());

    const managed: ManagedMediaElement = {
      key,
      mediaId,
      el,
      gainNode: null,
      sourceNode: null,
      lastUsed: performance.now(),
    };

    if (connectAudio && this.audioCtx && this.masterGain) {
      this.attachAudioGraph(managed);
    } else if (!connectAudio) {
      el.muted = true;
    }

    this.elements.set(key, managed);
    return managed;
  }

  private attachAudioGraph(managed: ManagedMediaElement): void {
    if (!this.audioCtx || !this.masterGain || managed.sourceNode) return;
    try {
      const src = this.audioCtx.createMediaElementSource(managed.el);
      const gain = this.audioCtx.createGain();
      src.connect(gain);
      gain.connect(this.masterGain);
      managed.sourceNode = src;
      managed.gainNode = gain;
      managed.el.muted = false;
      managed.el.volume = 1;
    } catch {
      // Fallback if already attached
    }
  }

  private disposeElement(m: ManagedMediaElement): void {
    try {
      m.el.pause();
      m.el.removeAttribute('src');
      m.el.load();
      m.sourceNode?.disconnect();
      m.gainNode?.disconnect();
    } catch {
      // ignore
    }
  }

  pauseAll(): void {
    for (const m of this.elements.values()) {
      if (!m.el.paused) m.el.pause();
      if (m.gainNode) m.gainNode.gain.value = 0;
    }
  }

  disposeAll(): void {
    for (const m of this.elements.values()) {
      this.disposeElement(m);
    }
    this.elements.clear();
    this.images.clear();
  }

  private computeFadeMultiplier(localTime: number, duration: number, fadeIn: number, fadeOut: number): number {
    let mult = 1;
    if (fadeIn > 0.001 && localTime < fadeIn) {
      mult *= Math.max(0, Math.min(1, localTime / fadeIn));
    }
    if (fadeOut > 0.001 && localTime > duration - fadeOut) {
      mult *= Math.max(0, Math.min(1, (duration - localTime) / fadeOut));
    }
    return mult;
  }

  /**
   * Synchronizes video/audio elements and renders the exact frame at `time` onto `canvas`.
   */
  renderFrame(
    canvas: HTMLCanvasElement,
    project: Project,
    mediaById: Map<string, MediaItem>,
    time: number,
    isPlaying: boolean,
    selectedTitleId: string | null,
    mutedTracks: { video: boolean; overlay: boolean; audio: Set<number> }
  ): void {
    const W = project.width;
    const H = project.height;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // 1. Clear to black (SPEC: gaps are black)
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    const activeKeys = new Set<string>();

    // 2. Main video track (V1)
    const activeClip = findActiveClip(project.clips, time);
    if (activeClip) {
      const media = mediaById.get(activeClip.mediaId);
      if (media) {
        const speed = activeClip.speed ?? 1;
        const dur = getClipDuration(activeClip);
        const localTime = Math.max(0, time - activeClip.start);
        const sourceTime = activeClip.in + localTime * speed;
        const fadeMult = this.computeFadeMultiplier(localTime, dur, activeClip.fadeIn, activeClip.fadeOut);

        let drawSource: CanvasImageSource | null = null;
        let srcW = media.width ?? W;
        let srcH = media.height ?? H;

        if (media.type === 'image') {
          const img = this.getOrCreateImage(media.id);
          if (img) {
            drawSource = img;
            srcW = img.naturalWidth || srcW;
            srcH = img.naturalHeight || srcH;
          }
        } else if (media.type === 'video') {
          const key = `clip:${activeClip.id}`;
          activeKeys.add(key);
          const wantsAudio = media.hasAudio && !activeClip.muted && !mutedTracks.video && activeClip.volume > 0;
          if (isPlaying && wantsAudio) this.ensureAudioContext();
          const managed = this.getOrCreateMediaElement(key, media.id, 'video', wantsAudio);
          const videoEl = managed.el as HTMLVideoElement;

          this.syncMediaElement(managed, sourceTime, speed, isPlaying, wantsAudio ? activeClip.volume * fadeMult : 0);

          if (videoEl.readyState >= 2) {
            drawSource = videoEl;
            srcW = videoEl.videoWidth || srcW;
            srcH = videoEl.videoHeight || srcH;
          }
        }

        if (drawSource) {
          this.drawVideoClip(ctx, drawSource, srcW, srcH, W, H, activeClip, localTime, fadeMult);
        }
      }
    }

    // 3. Overlay / PiP clips (V2)
    const overlays = project.overlayClips ?? [];
    for (const ov of overlays) {
      const dur = ov.out - ov.in;
      if (time < ov.start || time > ov.start + dur) continue;
      const media = mediaById.get(ov.mediaId);
      if (!media) continue;

      const localTime = Math.max(0, time - ov.start);
      const sourceTime = ov.in + localTime;
      const fadeMult = this.computeFadeMultiplier(localTime, dur, ov.fadeIn, ov.fadeOut);

      let drawSource: CanvasImageSource | null = null;
      let srcW = media.width ?? W;
      let srcH = media.height ?? H;

      if (media.type === 'image') {
        const img = this.getOrCreateImage(media.id);
        if (img) {
          drawSource = img;
          srcW = img.naturalWidth || srcW;
          srcH = img.naturalHeight || srcH;
        }
      } else if (media.type === 'video') {
        const key = `ov:${ov.id}`;
        activeKeys.add(key);
        const wantsAudio = media.hasAudio && !ov.muted && !mutedTracks.overlay && ov.volume > 0;
        if (isPlaying && wantsAudio) this.ensureAudioContext();
        const managed = this.getOrCreateMediaElement(key, media.id, 'video', wantsAudio);
        const videoEl = managed.el as HTMLVideoElement;
        this.syncMediaElement(managed, sourceTime, 1, isPlaying, wantsAudio ? ov.volume * fadeMult : 0);
        if (videoEl.readyState >= 2) {
          drawSource = videoEl;
          srcW = videoEl.videoWidth || srcW;
          srcH = videoEl.videoHeight || srcH;
        }
      }

      if (drawSource) {
        this.drawOverlayClip(ctx, drawSource, srcW, srcH, W, H, ov, fadeMult);
      }
    }

    // 4. Separate Audio Tracks (A1, A2, ... — may overlap)
    for (const aud of project.audio) {
      const speed = aud.speed ?? 1;
      const dur = (aud.out - aud.in) / speed;
      if (time < aud.start || time > aud.start + dur) continue;
      const media = mediaById.get(aud.mediaId);
      if (!media || !media.hasAudio) continue;

      const trackIdx = aud.track ?? 0;
      const wantsAudio = !aud.muted && !mutedTracks.audio.has(trackIdx) && aud.volume > 0;
      const key = `aud:${aud.id}`;
      activeKeys.add(key);

      if (isPlaying && wantsAudio) this.ensureAudioContext();
      const managed = this.getOrCreateMediaElement(key, media.id, 'audio', wantsAudio);
      const localTime = Math.max(0, time - aud.start);
      const sourceTime = aud.in + localTime * speed;
      const fadeMult = this.computeFadeMultiplier(localTime, dur, aud.fadeIn, aud.fadeOut);
      this.syncMediaElement(managed, sourceTime, speed, isPlaying, wantsAudio ? aud.volume * fadeMult : 0);
    }

    // Pause any elements that are no longer active at `time`
    for (const [key, m] of this.elements.entries()) {
      if (!activeKeys.has(key)) {
        if (!m.el.paused) m.el.pause();
        if (m.gainNode) m.gainNode.gain.value = 0;
      }
    }

    // 5. Titles
    this.lastTitleBounds.clear();
    for (const title of project.titles) {
      if (time < title.start || time > title.end) continue;
      const dur = title.end - title.start;
      const localTime = Math.max(0, time - title.start);
      const alpha = this.computeFadeMultiplier(localTime, dur, title.fadeIn ?? 0, title.fadeOut ?? 0);
      const bounds = drawTitleOnCanvas(ctx, title, W, H, alpha);
      this.lastTitleBounds.set(title.id, bounds);

      if (selectedTitleId === title.id) {
        ctx.save();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = Math.max(2, W / 500);
        ctx.setLineDash([8, 5]);
        ctx.strokeRect(bounds.x, bounds.y, bounds.width, bounds.height);
        // Corner resize handle
        const hs = Math.max(10, W / 120);
        ctx.setLineDash([]);
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(bounds.x + bounds.width - hs / 2, bounds.y + bounds.height - hs / 2, hs, hs);
        ctx.restore();
      }
    }
  }

  private syncMediaElement(
    managed: ManagedMediaElement,
    targetTime: number,
    speed: number,
    isPlaying: boolean,
    gain: number
  ): void {
    const el = managed.el;
    if (Math.abs(el.playbackRate - speed) > 0.01) {
      el.playbackRate = Math.max(0.25, Math.min(4, speed));
    }

    if (managed.gainNode) {
      managed.gainNode.gain.value = isPlaying ? Math.max(0, Math.min(2, gain)) : 0;
    } else {
      el.muted = !isPlaying || gain <= 0.001;
      el.volume = Math.max(0, Math.min(1, gain));
    }

    const drift = Math.abs(el.currentTime - targetTime);
    const seekThreshold = isPlaying ? 0.22 : 0.035;
    if (drift > seekThreshold && !el.seeking) {
      try {
        el.currentTime = Math.max(0, targetTime);
      } catch {
        // ignore until metadata loaded
      }
    }

    if (isPlaying && el.paused) {
      void el.play().catch(() => {
        // autoplay policy or loading
      });
    } else if (!isPlaying && !el.paused) {
      el.pause();
    }
  }

  private drawVideoClip(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    W: number,
    H: number,
    clip: Clip,
    localTime: number,
    fadeMult: number
  ): void {
    ctx.save();

    // Filter (color grading + blur)
    const brightness = 1 + (clip.brightness ?? 0);
    const contrast = clip.contrast ?? 1;
    const saturate = clip.saturation ?? 1;
    const blur = clip.blur ?? 0;
    const filterParts: string[] = [];
    if (Math.abs(brightness - 1) > 0.005) filterParts.push(`brightness(${brightness.toFixed(3)})`);
    if (Math.abs(contrast - 1) > 0.005) filterParts.push(`contrast(${contrast.toFixed(3)})`);
    if (Math.abs(saturate - 1) > 0.005) filterParts.push(`saturate(${saturate.toFixed(3)})`);
    if (blur > 0.05) filterParts.push(`blur(${blur.toFixed(1)}px)`);
    if (filterParts.length > 0) {
      ctx.filter = filterParts.join(' ');
    }

    // Transition offset / alpha
    let offsetX = 0;
    let alpha = fadeMult;
    const tr = clip.transitionIn;
    if (tr && tr.duration > 0.001 && localTime < tr.duration) {
      const p = Math.max(0, Math.min(1, localTime / tr.duration));
      if (tr.type === 'slideleft') {
        offsetX = W * (1 - p);
      } else if (tr.type === 'slideright') {
        offsetX = -W * (1 - p);
      } else {
        alpha *= p;
      }
    }

    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));

    if (clip.fit === 'cover') {
      const scale = Math.max(W / srcW, H / srcH);
      const dw = srcW * scale;
      const dh = srcH * scale;
      const dx = (W - dw) / 2 + offsetX;
      const dy = (H - dh) / 2;
      ctx.drawImage(source, dx, dy, dw, dh);
    } else {
      // SPEC default: centred, uncropped, on black
      const scale = Math.min(W / srcW, H / srcH);
      const dw = srcW * scale;
      const dh = srcH * scale;
      const dx = (W - dw) / 2 + offsetX;
      const dy = (H - dh) / 2;
      ctx.drawImage(source, dx, dy, dw, dh);
    }

    ctx.restore();
  }

  private drawOverlayClip(
    ctx: CanvasRenderingContext2D,
    source: CanvasImageSource,
    srcW: number,
    srcH: number,
    W: number,
    H: number,
    ov: OverlayClip,
    fadeMult: number
  ): void {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, (ov.opacity ?? 1) * fadeMult));
    const boxW = W * (ov.scale ?? 0.35);
    const boxH = H * (ov.scale ?? 0.35);
    const scale = Math.min(boxW / srcW, boxH / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    const dx = (ov.x ?? 0.5) * W - dw / 2;
    const dy = (ov.y ?? 0.5) * H - dh / 2;
    ctx.drawImage(source, dx, dy, dw, dh);
    ctx.restore();
  }
}

function findActiveClip(clips: Clip[], time: number): Clip | null {
  for (const c of clips) {
    const end = c.start + getClipDuration(c);
    if (time >= c.start && time < end) {
      return c;
    }
  }
  return null;
}
