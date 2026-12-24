import {
  getClipDuration,
  getClipEnd,
  getClipSpeed,
  getFadeFactor,
  getProjectDuration,
  getSourceTime,
  sortClipsByStart,
} from '@shared/timelineMath';
import { type Canvas2DLike, drawTitleToCanvas } from '@shared/titleRenderer';
import type {
  AudioClip,
  Clip,
  ClipFilters,
  MediaItem,
  OverlayClip,
  Project,
} from '@shared/types';
import { getMediaPreviewUrl } from '../api';

interface VideoPoolEntry {
  el: HTMLVideoElement;
  mediaId: string;
  gainNode: GainNode | null;
  sourceNode: MediaElementAudioSourceNode | null;
  pendingSeek: number | null;
  lastUsedFrame: number;
}

interface AudioPoolEntry {
  el: HTMLAudioElement;
  mediaId: string;
  gainNode: GainNode | null;
  pannerNode: StereoPannerNode | null;
  sourceNode: MediaElementAudioSourceNode | null;
}

function buildCssFilter(f: ClipFilters | undefined): string {
  if (!f) return 'none';
  const parts: string[] = [];
  const b = f.brightness ?? 0;
  const c = f.contrast ?? 0;
  const s = f.saturation ?? 0;
  const blur = f.blur ?? 0;
  if (Math.abs(b) > 1e-3) parts.push(`brightness(${Math.max(0, 1 + b * 0.5).toFixed(3)})`);
  if (Math.abs(c) > 1e-3) parts.push(`contrast(${Math.max(0.2, 1 + c).toFixed(3)})`);
  if (Math.abs(s) > 1e-3) parts.push(`saturate(${Math.max(0, 1 + s).toFixed(3)})`);
  if (blur > 0.05) parts.push(`blur(${blur.toFixed(1)}px)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function drawTemperatureAndVignette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  f: ClipFilters | undefined
): void {
  if (!f) return;
  const temp = f.temperature ?? 0;
  if (Math.abs(temp) > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle =
      temp > 0
        ? `rgba(255, 165, 70, ${Math.min(0.45, temp * 0.4).toFixed(3)})`
        : `rgba(70, 155, 255, ${Math.min(0.45, -temp * 0.4).toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  const vig = f.vignette ?? 0;
  if (vig > 0.01) {
    ctx.save();
    const cx = w / 2;
    const cy = h / 2;
    const rInner = Math.min(w, h) * (0.48 - vig * 0.16);
    const rOuter = Math.hypot(cx, cy);
    const grad = ctx.createRadialGradient(cx, cy, Math.max(1, rInner), cx, cy, rOuter);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.92, vig * 0.85).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}

export class PreviewEngine {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private offscreenCanvas: HTMLCanvasElement;
  private offscreenCtx: CanvasRenderingContext2D;
  private prevClipSnapshotCanvas: HTMLCanvasElement;
  private prevClipSnapshotCtx: CanvasRenderingContext2D;
  private lastMainClipId: string | null = null;

  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private fftBufL = new Float32Array(256);
  private fftBufR = new Float32Array(256);

  // Pools keyed by item id (clip.id / overlay.id / audio.id) so duplicate uses of same media never fight
  private videoPool = new Map<string, VideoPoolEntry>();
  private audioPool = new Map<string, AudioPoolEntry>();
  private imagePool = new Map<string, HTMLImageElement>();

  private frameCounter = 0;
  private rafId: number | null = null;
  private lastTickPerf = 0;
  private isPlaying = false;
  private playbackRate = 1;
  private loopPlayback = false;
  private currentTime = 0;

  private project: Project | null = null;
  private mediaMap = new Map<string, MediaItem>();
  private trackMutes: Record<string, boolean> = {};
  private trackSolos: Record<string, boolean> = {};
  private masterVolume = 1;
  private masterMuted = false;

  private onTimeUpdate: (t: number) => void;
  private onPlayStateChange: (playing: boolean) => void;

  constructor(
    onTimeUpdate: (t: number) => void,
    onPlayStateChange: (playing: boolean) => void
  ) {
    this.onTimeUpdate = onTimeUpdate;
    this.onPlayStateChange = onPlayStateChange;
    this.offscreenCanvas = document.createElement('canvas');
    this.offscreenCtx = this.offscreenCanvas.getContext('2d')!;
    this.prevClipSnapshotCanvas = document.createElement('canvas');
    this.prevClipSnapshotCtx = this.prevClipSnapshotCanvas.getContext('2d')!;
  }

  attachCanvas(canvas: HTMLCanvasElement | null): void {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext('2d') : null;
    if (this.project) {
      this.syncCanvasDimensions();
      this.renderFrame(this.currentTime);
    }
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.audioCtx = new AC();
      this.masterGain = this.audioCtx.createGain();
      const splitter = this.audioCtx.createChannelSplitter(2);
      this.analyserL = this.audioCtx.createAnalyser();
      this.analyserR = this.audioCtx.createAnalyser();
      this.analyserL.fftSize = 256;
      this.analyserR.fftSize = 256;
      this.masterGain.connect(this.audioCtx.destination);
      this.masterGain.connect(splitter);
      splitter.connect(this.analyserL, 0);
      splitter.connect(this.analyserR, 1);
      this.applyMasterGain();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private applyMasterGain(): void {
    if (!this.masterGain || !this.audioCtx) return;
    const target = this.masterMuted ? 0 : this.masterVolume;
    this.masterGain.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.015);
  }

  updateState(params: {
    project: Project | null;
    media: MediaItem[];
    isPlaying: boolean;
    currentTime: number;
    playbackRate: number;
    loopPlayback: boolean;
    masterVolume: number;
    masterMuted: boolean;
    trackMutes: Record<string, boolean>;
    trackSolos: Record<string, boolean>;
  }): void {
    const prevPlaying = this.isPlaying;
    const prevProjectId = this.project?.id;
    this.project = params.project;
    this.mediaMap.clear();
    for (const m of params.media) this.mediaMap.set(m.id, m);

    this.playbackRate = params.playbackRate;
    this.loopPlayback = params.loopPlayback;
    this.masterVolume = params.masterVolume;
    this.masterMuted = params.masterMuted;
    this.trackMutes = params.trackMutes;
    this.trackSolos = params.trackSolos;
    this.applyMasterGain();

    if (prevProjectId && this.project && prevProjectId !== this.project.id) {
      this.disposeMediaPools();
    }

    this.syncCanvasDimensions();
    this.pruneUnusedPools();

    // Detect external seek (user scrubbed or jumped)
    if (Math.abs(params.currentTime - this.currentTime) > 0.025 || !params.isPlaying) {
      this.currentTime = params.currentTime;
      if (!params.isPlaying) {
        this.seekAllForPausedTime(this.currentTime);
      }
    }

    if (params.isPlaying !== prevPlaying) {
      this.isPlaying = params.isPlaying;
      if (this.isPlaying) {
        this.ensureAudioContext();
        this.lastTickPerf = performance.now();
        this.startLoop();
      } else {
        this.stopLoop();
        this.pauseAllMedia();
        this.seekAllForPausedTime(this.currentTime);
      }
    }

    if (!this.isPlaying) {
      this.renderFrame(this.currentTime);
    }
  }

  private syncCanvasDimensions(): void {
    if (!this.canvas || !this.project) return;
    // Cap internal preview buffer at 1920x1080 (or exact project aspect ratio) for rock-solid 60fps
    const maxDim = 1920;
    const scale = Math.min(1, maxDim / Math.max(this.project.width, this.project.height));
    const w = Math.max(2, Math.round(this.project.width * scale));
    const h = Math.max(2, Math.round(this.project.height * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    if (this.offscreenCanvas.width !== w || this.offscreenCanvas.height !== h) {
      this.offscreenCanvas.width = w;
      this.offscreenCanvas.height = h;
    }
    if (this.prevClipSnapshotCanvas.width !== w || this.prevClipSnapshotCanvas.height !== h) {
      this.prevClipSnapshotCanvas.width = w;
      this.prevClipSnapshotCanvas.height = h;
    }
  }

  private getOrCreateImage(mediaId: string): HTMLImageElement {
    const existing = this.imagePool.get(mediaId);
    if (existing) return existing;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!this.isPlaying) this.renderFrame(this.currentTime);
    };
    img.src = getMediaPreviewUrl(mediaId);
    this.imagePool.set(mediaId, img);
    return img;
  }

  private getOrCreateVideo(slotId: string, mediaId: string, hasAudio: boolean): VideoPoolEntry {
    const existing = this.videoPool.get(slotId);
    if (existing && existing.mediaId === mediaId) {
      existing.lastUsedFrame = this.frameCounter;
      if (hasAudio && !existing.sourceNode && this.audioCtx && this.masterGain) {
        this.wireVideoAudio(existing);
      }
      return existing;
    }
    if (existing) {
      this.destroyVideoEntry(existing);
      this.videoPool.delete(slotId);
    }

    const el = document.createElement('video');
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.playsInline = true;
    el.muted = !hasAudio;
    el.src = getMediaPreviewUrl(mediaId);

    const entry: VideoPoolEntry = {
      el,
      mediaId,
      gainNode: null,
      sourceNode: null,
      pendingSeek: null,
      lastUsedFrame: this.frameCounter,
    };

    el.addEventListener('seeked', () => {
      if (entry.pendingSeek !== null && !this.isPlaying) {
        const next = entry.pendingSeek;
        entry.pendingSeek = null;
        if (Math.abs(el.currentTime - next) > 0.01) {
          el.currentTime = next;
          return;
        }
      }
      if (!this.isPlaying) this.renderFrame(this.currentTime);
    });
    el.addEventListener('loadeddata', () => {
      if (!this.isPlaying) {
        this.seekAllForPausedTime(this.currentTime);
        this.renderFrame(this.currentTime);
      }
    });

    if (hasAudio && this.audioCtx && this.masterGain) {
      this.wireVideoAudio(entry);
    }

    this.videoPool.set(slotId, entry);
    return entry;
  }

  private wireVideoAudio(entry: VideoPoolEntry): void {
    if (!this.audioCtx || !this.masterGain || entry.sourceNode) return;
    try {
      entry.el.muted = false;
      const src = this.audioCtx.createMediaElementSource(entry.el);
      const gain = this.audioCtx.createGain();
      gain.gain.value = 1;
      src.connect(gain);
      gain.connect(this.masterGain);
      entry.sourceNode = src;
      entry.gainNode = gain;
    } catch {
      // Fallback if already attached
    }
  }

  private getOrCreateAudio(slotId: string, mediaId: string): AudioPoolEntry {
    const existing = this.audioPool.get(slotId);
    if (existing && existing.mediaId === mediaId) {
      if (!existing.sourceNode && this.audioCtx && this.masterGain) {
        this.wireAudioElement(existing);
      }
      return existing;
    }
    if (existing) {
      this.destroyAudioEntry(existing);
      this.audioPool.delete(slotId);
    }

    const el = document.createElement('audio');
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    el.src = getMediaPreviewUrl(mediaId);

    const entry: AudioPoolEntry = {
      el,
      mediaId,
      gainNode: null,
      pannerNode: null,
      sourceNode: null,
    };

    if (this.audioCtx && this.masterGain) {
      this.wireAudioElement(entry);
    }

    this.audioPool.set(slotId, entry);
    return entry;
  }

  private wireAudioElement(entry: AudioPoolEntry): void {
    if (!this.audioCtx || !this.masterGain || entry.sourceNode) return;
    try {
      const src = this.audioCtx.createMediaElementSource(entry.el);
      const gain = this.audioCtx.createGain();
      const panner = this.audioCtx.createStereoPanner();
      src.connect(gain);
      gain.connect(panner);
      panner.connect(this.masterGain);
      entry.sourceNode = src;
      entry.gainNode = gain;
      entry.pannerNode = panner;
    } catch {
      // ignore
    }
  }

  private destroyVideoEntry(entry: VideoPoolEntry): void {
    try {
      entry.el.pause();
      entry.el.removeAttribute('src');
      entry.el.load();
      entry.sourceNode?.disconnect();
      entry.gainNode?.disconnect();
    } catch {
      // ignore
    }
  }

  private destroyAudioEntry(entry: AudioPoolEntry): void {
    try {
      entry.el.pause();
      entry.el.removeAttribute('src');
      entry.el.load();
      entry.sourceNode?.disconnect();
      entry.gainNode?.disconnect();
      entry.pannerNode?.disconnect();
    } catch {
      // ignore
    }
  }

  private pruneUnusedPools(): void {
    if (!this.project) return;
    const validVideoSlots = new Set<string>();
    for (const c of this.project.clips) validVideoSlots.add(`clip:${c.id}`);
    for (const o of this.project.overlays ?? []) validVideoSlots.add(`ov:${o.id}`);
    for (const [key, entry] of this.videoPool) {
      if (!validVideoSlots.has(key)) {
        this.destroyVideoEntry(entry);
        this.videoPool.delete(key);
      }
    }

    const validAudioSlots = new Set<string>();
    for (const a of this.project.audio) validAudioSlots.add(`audio:${a.id}`);
    for (const [key, entry] of this.audioPool) {
      if (!validAudioSlots.has(key)) {
        this.destroyAudioEntry(entry);
        this.audioPool.delete(key);
      }
    }
  }

  private isTrackAudible(trackKey: string): boolean {
    const anySolo = Object.values(this.trackSolos).some(Boolean);
    if (anySolo) return Boolean(this.trackSolos[trackKey]);
    return !this.trackMutes[trackKey];
  }

  private pauseAllMedia(): void {
    for (const entry of this.videoPool.values()) {
      if (!entry.el.paused) entry.el.pause();
    }
    for (const entry of this.audioPool.values()) {
      if (!entry.el.paused) entry.el.pause();
    }
  }

  private seekVideoClean(entry: VideoPoolEntry, targetTime: number): void {
    const el = entry.el;
    if (el.readyState < 1) return;
    const clamped = Math.max(0, Math.min(Number.isFinite(el.duration) ? el.duration - 0.005 : targetTime, targetTime));
    if (Math.abs(el.currentTime - clamped) < 0.015) return;
    if (el.seeking) {
      entry.pendingSeek = clamped;
    } else {
      entry.pendingSeek = null;
      el.currentTime = clamped;
    }
  }

  private seekAllForPausedTime(t: number): void {
    if (!this.project) return;
    for (const c of this.project.clips) {
      const m = this.mediaMap.get(c.mediaId);
      if (!m || m.type !== 'video') continue;
      const end = getClipEnd(c);
      if (t >= c.start - 0.02 && t <= end + 0.02) {
        const entry = this.getOrCreateVideo(`clip:${c.id}`, c.mediaId, m.hasAudio);
        this.seekVideoClean(entry, getSourceTime(t, c));
      }
    }
    for (const o of this.project.overlays ?? []) {
      const m = this.mediaMap.get(o.mediaId);
      if (!m || m.type !== 'video') continue;
      const end = getClipEnd(o);
      if (t >= o.start - 0.02 && t <= end + 0.02) {
        const entry = this.getOrCreateVideo(`ov:${o.id}`, o.mediaId, m.hasAudio);
        this.seekVideoClean(entry, getSourceTime(t, o));
      }
    }
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      if (!this.isPlaying) {
        this.rafId = null;
        return;
      }
      const dt = Math.min(0.1, Math.max(0, (now - this.lastTickPerf) / 1000));
      this.lastTickPerf = now;

      if (this.project) {
        const total = getProjectDuration(this.project);
        let nextTime = this.currentTime + dt * this.playbackRate;
        if (total > 0 && nextTime >= total) {
          if (this.loopPlayback) {
            nextTime = 0;
          } else {
            nextTime = total;
            this.currentTime = nextTime;
            this.isPlaying = false;
            this.pauseAllMedia();
            this.renderFrame(this.currentTime);
            this.onTimeUpdate(this.currentTime);
            this.onPlayStateChange(false);
            this.rafId = null;
            return;
          }
        }
        this.currentTime = nextTime;
        this.syncPlaybackMedia(this.currentTime);
        this.renderFrame(this.currentTime);
        this.onTimeUpdate(this.currentTime);
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private syncPlaybackMedia(t: number): void {
    if (!this.project) return;
    const activeVideoSlots = new Set<string>();
    const activeAudioSlots = new Set<string>();
    const v1Audible = this.isTrackAudible('v1');

    // Sync main clips (plus pre-warm next clip!)
    const sorted = sortClipsByStart(this.project.clips);
    for (let i = 0; i < sorted.length; i++) {
      const c = sorted[i];
      const m = this.mediaMap.get(c.mediaId);
      if (!m || m.type !== 'video') continue;
      const dur = getClipDuration(c);
      const end = c.start + dur;
      const slot = `clip:${c.id}`;

      if (t >= c.start && t < end) {
        activeVideoSlots.add(slot);
        const entry = this.getOrCreateVideo(slot, c.mediaId, m.hasAudio);
        const targetSrc = getSourceTime(t, c);
        const rate = Math.max(0.25, Math.min(4, getClipSpeed(c) * this.playbackRate));
        if (Math.abs(entry.el.playbackRate - rate) > 0.01) entry.el.playbackRate = rate;
        if (entry.el.readyState >= 2 && Math.abs(entry.el.currentTime - targetSrc) > 0.14) {
          entry.el.currentTime = targetSrc;
        }
        const fade = getFadeFactor(t - c.start, dur, c.fadeIn, c.fadeOut);
        const gainVal = !m.hasAudio || c.muted || !v1Audible ? 0 : c.volume * fade;
        if (entry.gainNode && this.audioCtx) {
          entry.gainNode.gain.setTargetAtTime(gainVal, this.audioCtx.currentTime, 0.015);
        } else {
          entry.el.muted = gainVal <= 0.001;
          entry.el.volume = Math.min(1, gainVal);
        }
        if (entry.el.paused && entry.el.readyState >= 2) {
          void entry.el.play().catch(() => {});
        }
      } else if (t >= c.start - 1.5 && t < c.start) {
        // Pre-warm upcoming video clip right at its `in` point!
        const entry = this.getOrCreateVideo(slot, c.mediaId, m.hasAudio);
        if (!entry.el.paused) entry.el.pause();
        if (entry.el.readyState >= 1 && Math.abs(entry.el.currentTime - c.in) > 0.05) {
          entry.el.currentTime = c.in;
        }
      }
    }

    // Sync overlays
    const ovAudible = this.isTrackAudible('ov1');
    for (const o of this.project.overlays ?? []) {
      const m = this.mediaMap.get(o.mediaId);
      if (!m || m.type !== 'video') continue;
      const dur = getClipDuration(o);
      const end = o.start + dur;
      const slot = `ov:${o.id}`;
      if (t >= o.start && t < end) {
        activeVideoSlots.add(slot);
        const entry = this.getOrCreateVideo(slot, o.mediaId, m.hasAudio);
        const targetSrc = getSourceTime(t, o);
        const rate = Math.max(0.25, Math.min(4, getClipSpeed(o) * this.playbackRate));
        if (Math.abs(entry.el.playbackRate - rate) > 0.01) entry.el.playbackRate = rate;
        if (entry.el.readyState >= 2 && Math.abs(entry.el.currentTime - targetSrc) > 0.14) {
          entry.el.currentTime = targetSrc;
        }
        const fade = getFadeFactor(t - o.start, dur, o.fadeIn ?? 0, o.fadeOut ?? 0);
        const gainVal = !m.hasAudio || o.muted || !ovAudible ? 0 : (o.volume ?? 1) * fade;
        if (entry.gainNode && this.audioCtx) {
          entry.gainNode.gain.setTargetAtTime(gainVal, this.audioCtx.currentTime, 0.015);
        } else {
          entry.el.muted = gainVal <= 0.001;
          entry.el.volume = Math.min(1, gainVal);
        }
        if (entry.el.paused && entry.el.readyState >= 2) {
          void entry.el.play().catch(() => {});
        }
      }
    }

    // Pause inactive videos
    for (const [slot, entry] of this.videoPool) {
      if (!activeVideoSlots.has(slot)) {
        if (!entry.el.paused) entry.el.pause();
        if (entry.gainNode && this.audioCtx) {
          entry.gainNode.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);
        }
      }
    }

    // Sync audio tracks
    for (const a of this.project.audio) {
      const m = this.mediaMap.get(a.mediaId);
      if (!m || !m.hasAudio) continue;
      const dur = getClipDuration(a);
      const end = a.start + dur;
      const slot = `audio:${a.id}`;
      const trackKey = `a${(a.track ?? 0) + 1}`;
      const trackOk = this.isTrackAudible(trackKey);

      if (t >= a.start && t < end) {
        activeAudioSlots.add(slot);
        const entry = this.getOrCreateAudio(slot, a.mediaId);
        const targetSrc = getSourceTime(t, a);
        const rate = Math.max(0.25, Math.min(4, getClipSpeed(a) * this.playbackRate));
        if (Math.abs(entry.el.playbackRate - rate) > 0.01) entry.el.playbackRate = rate;
        if (entry.el.readyState >= 2 && Math.abs(entry.el.currentTime - targetSrc) > 0.14) {
          entry.el.currentTime = targetSrc;
        }
        const fade = getFadeFactor(t - a.start, dur, a.fadeIn, a.fadeOut);
        const gainVal = a.muted || !trackOk ? 0 : a.volume * fade;
        if (entry.gainNode && this.audioCtx) {
          entry.gainNode.gain.setTargetAtTime(gainVal, this.audioCtx.currentTime, 0.015);
        } else {
          entry.el.muted = gainVal <= 0.001;
          entry.el.volume = Math.min(1, gainVal);
        }
        if (entry.pannerNode && this.audioCtx) {
          entry.pannerNode.pan.setTargetAtTime(a.pan ?? 0, this.audioCtx.currentTime, 0.015);
        }
        if (entry.el.paused && entry.el.readyState >= 2) {
          void entry.el.play().catch(() => {});
        }
      }
    }

    for (const [slot, entry] of this.audioPool) {
      if (!activeAudioSlots.has(slot)) {
        if (!entry.el.paused) entry.el.pause();
        if (entry.gainNode && this.audioCtx) {
          entry.gainNode.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);
        }
      }
    }
  }

  private drawClipToContext(
    targetCtx: CanvasRenderingContext2D,
    w: number,
    h: number,
    clip: Clip,
    t: number,
    bgColor: string
  ): boolean {
    const media = this.mediaMap.get(clip.mediaId);
    if (!media) return false;

    let source: HTMLVideoElement | HTMLImageElement | null = null;
    let srcW = 0;
    let srcH = 0;

    if (media.type === 'image') {
      const img = this.getOrCreateImage(media.id);
      if (img.complete && img.naturalWidth > 0) {
        source = img;
        srcW = img.naturalWidth;
        srcH = img.naturalHeight;
      }
    } else if (media.type === 'video') {
      const entry = this.getOrCreateVideo(`clip:${clip.id}`, clip.mediaId, media.hasAudio);
      if (entry.el.readyState >= 2 && entry.el.videoWidth > 0) {
        source = entry.el;
        srcW = entry.el.videoWidth;
        srcH = entry.el.videoHeight;
      }
    }

    targetCtx.fillStyle = bgColor;
    targetCtx.fillRect(0, 0, w, h);

    if (!source || srcW === 0 || srcH === 0) return false;

    const fit = clip.fit ?? 'contain';
    let drawW = w;
    let drawH = h;
    if (fit === 'contain') {
      const s = Math.min(w / srcW, h / srcH);
      drawW = srcW * s;
      drawH = srcH * s;
    } else if (fit === 'cover') {
      const s = Math.max(w / srcW, h / srcH);
      drawW = srcW * s;
      drawH = srcH * s;
    }

    const scale = clip.scale ?? 1;
    const offX = (clip.offsetX ?? 0) * w;
    const offY = (clip.offsetY ?? 0) * h;
    const rotRad = ((clip.rotation ?? 0) * Math.PI) / 180;
    const opacity = clip.opacity ?? 1;

    targetCtx.save();
    targetCtx.globalAlpha = Math.max(0, Math.min(1, opacity));
    targetCtx.filter = buildCssFilter(clip.filters);
    targetCtx.translate(w / 2 + offX, h / 2 + offY);
    if (Math.abs(rotRad) > 1e-4) targetCtx.rotate(rotRad);
    targetCtx.scale(
      (clip.flipH ? -1 : 1) * scale,
      (clip.flipV ? -1 : 1) * scale
    );
    targetCtx.drawImage(source, -drawW / 2, -drawH / 2, drawW, drawH);
    targetCtx.restore();

    drawTemperatureAndVignette(targetCtx, w, h, clip.filters);

    // Visual fade from/to black (exact SPEC match)
    const dur = getClipDuration(clip);
    const fade = getFadeFactor(t - clip.start, dur, clip.fadeIn, clip.fadeOut);
    if (fade < 0.999) {
      targetCtx.save();
      targetCtx.fillStyle = `rgba(0, 0, 0, ${(1 - fade).toFixed(4)})`;
      targetCtx.fillRect(0, 0, w, h);
      targetCtx.restore();
    }

    return true;
  }

  private drawOverlayClip(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    ov: OverlayClip,
    t: number
  ): void {
    const media = this.mediaMap.get(ov.mediaId);
    if (!media) return;
    let source: HTMLVideoElement | HTMLImageElement | null = null;
    let srcW = 0;
    let srcH = 0;

    if (media.type === 'image') {
      const img = this.getOrCreateImage(media.id);
      if (img.complete && img.naturalWidth > 0) {
        source = img;
        srcW = img.naturalWidth;
        srcH = img.naturalHeight;
      }
    } else if (media.type === 'video') {
      const entry = this.getOrCreateVideo(`ov:${ov.id}`, ov.mediaId, media.hasAudio);
      if (entry.el.readyState >= 2 && entry.el.videoWidth > 0) {
        source = entry.el;
        srcW = entry.el.videoWidth;
        srcH = entry.el.videoHeight;
      }
    }
    if (!source || srcW === 0 || srcH === 0) return;

    const dur = getClipDuration(ov);
    const fade = getFadeFactor(t - ov.start, dur, ov.fadeIn ?? 0, ov.fadeOut ?? 0);
    const alpha = (ov.opacity ?? 1) * fade;
    if (alpha <= 0.001) return;

    const boxW = ov.width * w;
    const boxH = ov.height * h;
    const left = ov.x * w - boxW / 2;
    const top = ov.y * h - boxH / 2;
    const radius = ((ov.borderRadius ?? 0) / 1080) * h;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.beginPath();
    if (radius > 0 && typeof ctx.roundRect === 'function') {
      ctx.roundRect(left, top, boxW, boxH, Math.min(radius, boxW / 2, boxH / 2));
    } else {
      ctx.rect(left, top, boxW, boxH);
    }
    ctx.clip();

    // Cover-crop media inside overlay box (matching ffmpeg export!)
    const scale = Math.max(boxW / srcW, boxH / srcH);
    const dw = srcW * scale;
    const dh = srcH * scale;
    ctx.filter = buildCssFilter(ov.filters);
    ctx.drawImage(source, left + (boxW - dw) / 2, top + (boxH - dh) / 2, dw, dh);
    ctx.restore();
  }

  renderFrame(t: number): void {
    if (!this.canvas || !this.ctx || !this.project) return;
    this.frameCounter++;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const bgColor = this.project.backgroundColor || '#000000';

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, w, h);

    // 1. Main Video Track (V1)
    const sorted = sortClipsByStart(this.project.clips);
    const activeIdx = sorted.findIndex((c) => t >= c.start - 1e-6 && t < getClipEnd(c) - 1e-6);

    if (activeIdx !== -1) {
      const clip = sorted[activeIdx];
      const prevClip = activeIdx > 0 ? sorted[activeIdx - 1] : null;
      const trans = clip.transitionIn;
      const localT = t - clip.start;
      const isTouchingPrev = prevClip !== null && Math.abs(getClipEnd(prevClip) - clip.start) < 0.06;

      if (
        trans &&
        trans.type !== 'none' &&
        trans.duration > 0.02 &&
        isTouchingPrev &&
        localT >= 0 &&
        localT < trans.duration
      ) {
        const p = Math.max(0, Math.min(1, localT / trans.duration));
        // Render incoming clip into offscreen canvas
        this.drawClipToContext(this.offscreenCtx, w, h, clip, t, bgColor);

        // Background is outgoing clip's snapshot (or prev clip drawn cleanly)
        if (this.lastMainClipId !== prevClip!.id) {
          this.drawClipToContext(
            this.prevClipSnapshotCtx,
            w,
            h,
            prevClip!,
            Math.max(prevClip!.start, getClipEnd(prevClip!) - 0.02),
            bgColor
          );
        }

        ctx.drawImage(this.prevClipSnapshotCanvas, 0, 0);
        ctx.save();
        switch (trans.type) {
          case 'dissolve':
            ctx.globalAlpha = p;
            ctx.drawImage(this.offscreenCanvas, 0, 0);
            break;
          case 'fadeBlack':
            if (p < 0.5) {
              ctx.fillStyle = `rgba(0,0,0,${(p * 2).toFixed(3)})`;
              ctx.fillRect(0, 0, w, h);
            } else {
              ctx.drawImage(this.offscreenCanvas, 0, 0);
              ctx.fillStyle = `rgba(0,0,0,${((1 - p) * 2).toFixed(3)})`;
              ctx.fillRect(0, 0, w, h);
            }
            break;
          case 'wipeLeft':
            ctx.beginPath();
            ctx.rect(w * (1 - p), 0, w * p, h);
            ctx.clip();
            ctx.drawImage(this.offscreenCanvas, 0, 0);
            break;
          case 'wipeRight':
            ctx.beginPath();
            ctx.rect(0, 0, w * p, h);
            ctx.clip();
            ctx.drawImage(this.offscreenCanvas, 0, 0);
            break;
          case 'slideLeft':
            ctx.drawImage(this.offscreenCanvas, w * (1 - p), 0);
            break;
          case 'slideRight':
            ctx.drawImage(this.offscreenCanvas, -w * (1 - p), 0);
            break;
          case 'zoomIn': {
            const sc = 1 + (1 - p) * 0.25;
            ctx.globalAlpha = p;
            ctx.translate(w / 2, h / 2);
            ctx.scale(sc, sc);
            ctx.drawImage(this.offscreenCanvas, -w / 2, -h / 2);
            break;
          }
          default:
            ctx.drawImage(this.offscreenCanvas, 0, 0);
        }
        ctx.restore();
      } else {
        const drew = this.drawClipToContext(ctx, w, h, clip, t, bgColor);
        if (drew) {
          this.prevClipSnapshotCtx.drawImage(this.canvas, 0, 0);
          this.lastMainClipId = clip.id;
        }
      }
    }

    // 2. Overlay / B-Roll Track
    for (const ov of this.project.overlays ?? []) {
      if (t >= ov.start - 1e-6 && t < getClipEnd(ov) - 1e-6) {
        this.drawOverlayClip(ctx, w, h, ov, t);
      }
    }

    // 3. Titles & Captions (exact shared renderer!)
    for (const title of this.project.titles) {
      if (t >= title.start - 1e-6 && t <= title.end + 1e-6) {
        drawTitleToCanvas(ctx as unknown as Canvas2DLike, title, w, h, t);
      }
    }
  }

  getAudioLevels(): [number, number] {
    if (!this.isPlaying || !this.analyserL || !this.analyserR) return [0, 0];
    this.analyserL.getFloatTimeDomainData(this.fftBufL);
    this.analyserR.getFloatTimeDomainData(this.fftBufR);
    let maxL = 0;
    let maxR = 0;
    for (let i = 0; i < this.fftBufL.length; i++) {
      const a = Math.abs(this.fftBufL[i]);
      if (a > maxL) maxL = a;
      const b = Math.abs(this.fftBufR[i]);
      if (b > maxR) maxR = b;
    }
    return [Math.min(1, maxL), Math.min(1, maxR)];
  }

  private disposeMediaPools(): void {
    for (const entry of this.videoPool.values()) this.destroyVideoEntry(entry);
    for (const entry of this.audioPool.values()) this.destroyAudioEntry(entry);
    this.videoPool.clear();
    this.audioPool.clear();
    this.imagePool.clear();
    this.lastMainClipId = null;
  }

  dispose(): void {
    this.stopLoop();
    this.disposeMediaPools();
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
