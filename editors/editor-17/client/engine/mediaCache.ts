import { computeFadeGain, getClipEnd, getClipSpeed, getClipTimelineDuration } from '../../shared/time.ts';
import type { AudioEq, MediaItem, Project } from '../../shared/types.ts';
import { getMediaPlayableUrl } from '../api.ts';

interface MediaNodeEntry {
  key: string;
  mediaId: string;
  kind: 'video' | 'audio';
  el: HTMLVideoElement | HTMLAudioElement;
  gainNode: GainNode | null;
  pannerNode: StereoPannerNode | null;
  eqLow: BiquadFilterNode | null;
  eqMid: BiquadFilterNode | null;
  eqHigh: BiquadFilterNode | null;
  audioWired: boolean;
  lastUsedMs: number;
  ready: boolean;
  lastTargetTime: number;
}

class MediaPlaybackCache {
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyserL: AnalyserNode | null = null;
  private analyserR: AnalyserNode | null = null;
  private fftBufL = new Float32Array(256);
  private fftBufR = new Float32Array(256);

  private entries = new Map<string, MediaNodeEntry>();
  private images = new Map<string, HTMLImageElement>();
  private imageLoading = new Set<string>();
  private onFrameReadyCallbacks = new Set<() => void>();

  onFrameReady(cb: () => void): () => void {
    this.onFrameReadyCallbacks.add(cb);
    return () => this.onFrameReadyCallbacks.delete(cb);
  }

  private notifyFrameReady(): void {
    for (const cb of this.onFrameReadyCallbacks) cb();
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      const ctx = new Ctx();
      const master = ctx.createGain();
      const splitter = ctx.createChannelSplitter(2);
      const aL = ctx.createAnalyser();
      const aR = ctx.createAnalyser();
      aL.fftSize = 256;
      aR.fftSize = 256;
      aL.smoothingTimeConstant = 0.65;
      aR.smoothingTimeConstant = 0.65;

      master.connect(ctx.destination);
      master.connect(splitter);
      splitter.connect(aL, 0);
      splitter.connect(aR, 1);

      this.audioCtx = ctx;
      this.masterGain = master;
      this.analyserL = aL;
      this.analyserR = aR;
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  unlockAudio(): void {
    this.ensureAudioContext();
  }

  setMasterGain(volume: number, muted: boolean): void {
    if (!this.masterGain || !this.audioCtx) return;
    const target = muted ? 0 : Math.max(0, Math.min(1, volume));
    this.masterGain.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.015);
  }

  getAudioLevels(): { left: number; right: number } {
    if (!this.analyserL || !this.analyserR || !this.audioCtx || this.audioCtx.state !== 'running') {
      return { left: 0, right: 0 };
    }
    this.analyserL.getFloatTimeDomainData(this.fftBufL);
    this.analyserR.getFloatTimeDomainData(this.fftBufR);
    let peakL = 0;
    let peakR = 0;
    for (let i = 0; i < this.fftBufL.length; i++) {
      const a = Math.abs(this.fftBufL[i]);
      if (a > peakL) peakL = a;
      const b = Math.abs(this.fftBufR[i]);
      if (b > peakR) peakR = b;
    }
    return {
      left: Math.min(1, peakL),
      right: Math.min(1, peakR),
    };
  }

  getImage(mediaId: string): HTMLImageElement | null {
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
        this.notifyFrameReady();
      };
      img.onerror = () => {
        this.imageLoading.delete(mediaId);
      };
      img.src = getMediaPlayableUrl(mediaId);
      this.images.set(mediaId, img);
    }
    return null;
  }

  private getOrCreateEntry(key: string, mediaId: string, kind: 'video' | 'audio'): MediaNodeEntry {
    const existing = this.entries.get(key);
    if (existing && existing.mediaId === mediaId) {
      existing.lastUsedMs = performance.now();
      return existing;
    }
    if (existing) {
      this.disposeEntry(existing);
      this.entries.delete(key);
    }

    const el = kind === 'video' ? document.createElement('video') : document.createElement('audio');
    el.crossOrigin = 'anonymous';
    el.preload = 'auto';
    if (el instanceof HTMLVideoElement) {
      el.playsInline = true;
    }
    el.src = getMediaPlayableUrl(mediaId);

    const entry: MediaNodeEntry = {
      key,
      mediaId,
      kind,
      el,
      gainNode: null,
      pannerNode: null,
      eqLow: null,
      eqMid: null,
      eqHigh: null,
      audioWired: false,
      lastUsedMs: performance.now(),
      ready: false,
      lastTargetTime: -1,
    };

    const markReady = () => {
      entry.ready = true;
      this.notifyFrameReady();
    };
    el.addEventListener('loadeddata', markReady);
    el.addEventListener('seeked', () => this.notifyFrameReady());
    el.addEventListener('canplay', markReady);

    this.entries.set(key, entry);
    return entry;
  }

  private ensureEntryAudioWired(entry: MediaNodeEntry): void {
    if (entry.audioWired) return;
    const ctx = this.ensureAudioContext();
    if (!ctx || !this.masterGain) return;
    try {
      const src = ctx.createMediaElementSource(entry.el);
      const eqLow = ctx.createBiquadFilter();
      eqLow.type = 'peaking';
      eqLow.frequency.value = 120;
      eqLow.Q.value = 1;
      eqLow.gain.value = 0;

      const eqMid = ctx.createBiquadFilter();
      eqMid.type = 'peaking';
      eqMid.frequency.value = 1000;
      eqMid.Q.value = 1;
      eqMid.gain.value = 0;

      const eqHigh = ctx.createBiquadFilter();
      eqHigh.type = 'peaking';
      eqHigh.frequency.value = 6000;
      eqHigh.Q.value = 1;
      eqHigh.gain.value = 0;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      const gain = ctx.createGain();
      gain.gain.value = 1;

      src.connect(eqLow);
      eqLow.connect(eqMid);
      eqMid.connect(eqHigh);
      eqHigh.connect(panner);
      panner.connect(gain);
      gain.connect(this.masterGain);

      entry.eqLow = eqLow;
      entry.eqMid = eqMid;
      entry.eqHigh = eqHigh;
      entry.pannerNode = panner;
      entry.gainNode = gain;
      entry.audioWired = true;
    } catch {
      // Fallback: leave unwired if MediaElementSource cannot attach
    }
  }

  private applyAudioParams(
    entry: MediaNodeEntry,
    gainVal: number,
    pan = 0,
    eq?: AudioEq
  ): void {
    const safeGain = Math.max(0, Math.min(2.5, gainVal));
    if (entry.audioWired && this.audioCtx && entry.gainNode && entry.pannerNode) {
      entry.el.muted = false;
      entry.el.volume = 1;
      const now = this.audioCtx.currentTime;
      entry.gainNode.gain.setTargetAtTime(safeGain, now, 0.012);
      entry.pannerNode.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.015);
      if (entry.eqLow) entry.eqLow.gain.setTargetAtTime(eq?.low ?? 0, now, 0.02);
      if (entry.eqMid) entry.eqMid.gain.setTargetAtTime(eq?.mid ?? 0, now, 0.02);
      if (entry.eqHigh) entry.eqHigh.gain.setTargetAtTime(eq?.high ?? 0, now, 0.02);
    } else {
      entry.el.muted = safeGain <= 0.001;
      entry.el.volume = Math.min(1, safeGain);
    }
  }

  getVideoElement(key: string, mediaId: string): HTMLVideoElement {
    const entry = this.getOrCreateEntry(key, mediaId, 'video');
    return entry.el as HTMLVideoElement;
  }

  /**
   * Synchronizes all video and audio media elements for the current project timeline position.
   */
  syncTimeline(
    project: Project,
    mediaById: Map<string, MediaItem>,
    time: number,
    isPlaying: boolean,
    shuttleRate: number,
    monitorVolume: number,
    monitorMuted: boolean
  ): void {
    if (isPlaying && shuttleRate > 0) {
      this.ensureAudioContext();
    }
    this.setMasterGain(monitorVolume, monitorMuted);

    const activeKeys = new Set<string>();
    const prewarmKeys = new Set<string>();
    const playForward = isPlaying && shuttleRate > 0;

    const isTrackMuted = (trackKey: string) => Boolean(project.trackStates?.[trackKey]?.muted);
    const isTrackHidden = (trackKey: string) => Boolean(project.trackStates?.[trackKey]?.hidden);

    const syncElement = (opts: {
      key: string;
      mediaId: string;
      kind: 'video' | 'audio';
      sourceTime: number;
      speed: number;
      audible: boolean;
      gain: number;
      pan?: number;
      eq?: AudioEq;
      prewarmOnly?: boolean;
    }) => {
      const entry = this.getOrCreateEntry(opts.key, opts.mediaId, opts.kind);
      if (opts.prewarmOnly) {
        prewarmKeys.add(opts.key);
        if (!entry.el.paused) entry.el.pause();
        entry.el.muted = true;
        if (entry.el.readyState >= 1 && Math.abs(entry.el.currentTime - opts.sourceTime) > 0.15) {
          try {
            entry.el.currentTime = Math.max(0, opts.sourceTime);
          } catch {
            // ignore while loading
          }
        }
        return;
      }

      activeKeys.add(opts.key);
      const effectiveRate = Math.max(0.25, Math.min(4, opts.speed * Math.abs(shuttleRate || 1)));

      if (opts.audible && playForward) {
        this.ensureEntryAudioWired(entry);
        this.applyAudioParams(entry, opts.gain, opts.pan ?? 0, opts.eq);
      } else {
        if (entry.audioWired && this.audioCtx && entry.gainNode) {
          entry.gainNode.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);
        } else {
          entry.el.muted = true;
        }
      }

      if (playForward) {
        if (Math.abs(entry.el.playbackRate - effectiveRate) > 0.01) {
          entry.el.playbackRate = effectiveRate;
        }
        const drift = Math.abs(entry.el.currentTime - opts.sourceTime);
        if (entry.el.readyState >= 1 && drift > 0.18) {
          try {
            entry.el.currentTime = Math.max(0, opts.sourceTime);
          } catch {
            // ignore
          }
        }
        if (entry.el.paused) {
          entry.el.play().catch(() => {});
        }
      } else {
        if (!entry.el.paused) entry.el.pause();
        if (entry.el.readyState >= 1 && Math.abs(entry.el.currentTime - opts.sourceTime) > 0.012) {
          if (Math.abs(entry.lastTargetTime - opts.sourceTime) > 0.008 || !entry.el.seeking) {
            entry.lastTargetTime = opts.sourceTime;
            try {
              entry.el.currentTime = Math.max(0, opts.sourceTime);
            } catch {
              // ignore
            }
          }
        }
      }
    };

    // 1. V1 clips
    const sortedV1 = [...project.clips].sort((a, b) => a.start - b.start);
    const v1Hidden = isTrackHidden('v1');
    const v1Muted = isTrackMuted('v1');

    for (let i = 0; i < sortedV1.length; i++) {
      const clip = sortedV1[i];
      const media = mediaById.get(clip.mediaId);
      if (!media || media.type !== 'video') continue;

      const dur = getClipTimelineDuration(clip);
      const end = clip.start + dur;
      const speed = getClipSpeed(clip);

      // Check if clip is needed for an active transition right after it
      const nextClip = sortedV1[i + 1];
      let transEnd = end;
      if (nextClip?.transitionIn && Math.abs(nextClip.start - end) < 0.05) {
        transEnd = end + Math.min(nextClip.transitionIn.duration, dur * 0.9, getClipTimelineDuration(nextClip) * 0.9);
      }

      if (!v1Hidden && time >= clip.start - 0.001 && time < end) {
        const localT = Math.max(0, time - clip.start);
        const srcT = Math.min(clip.out, clip.in + localT * speed);
        const fadeGain = computeFadeGain(localT, dur, clip.fadeIn, clip.fadeOut);
        const audible = media.hasAudio && !clip.muted && !v1Muted && clip.volume > 0;
        syncElement({
          key: `v1:${clip.id}`,
          mediaId: clip.mediaId,
          kind: 'video',
          sourceTime: srcT,
          speed,
          audible,
          gain: clip.volume * fadeGain,
        });
      } else if (!v1Hidden && time >= end && time < transEnd) {
        // Hold outgoing frame at clip.out for transition visual
        syncElement({
          key: `v1:${clip.id}`,
          mediaId: clip.mediaId,
          kind: 'video',
          sourceTime: Math.max(clip.in, clip.out - 0.02),
          speed,
          audible: false,
          gain: 0,
          prewarmOnly: true,
        });
        activeKeys.add(`v1:${clip.id}`);
      } else if (!v1Hidden && clip.start > time && clip.start - time <= 1.8) {
        // Pre-warm upcoming clip so cut has zero black flash
        syncElement({
          key: `v1:${clip.id}`,
          mediaId: clip.mediaId,
          kind: 'video',
          sourceTime: clip.in,
          speed,
          audible: false,
          gain: 0,
          prewarmOnly: true,
        });
      }
    }

    // 2. V2+ Overlays
    if (Array.isArray(project.overlays)) {
      for (const ov of project.overlays) {
        const trackKey = `v${(ov.track ?? 0) + 2}`;
        if (isTrackHidden(trackKey)) continue;
        const media = mediaById.get(ov.mediaId);
        if (!media || media.type !== 'video') continue;
        const dur = getClipTimelineDuration(ov);
        const end = ov.start + dur;
        const speed = getClipSpeed(ov);
        if (time >= ov.start - 0.001 && time < end) {
          const localT = Math.max(0, time - ov.start);
          const srcT = Math.min(ov.out, ov.in + localT * speed);
          const fadeGain = computeFadeGain(localT, dur, ov.fadeIn, ov.fadeOut);
          const audible = media.hasAudio && !ov.muted && !isTrackMuted(trackKey) && ov.volume > 0;
          syncElement({
            key: `ov:${ov.id}`,
            mediaId: ov.mediaId,
            kind: 'video',
            sourceTime: srcT,
            speed,
            audible,
            gain: ov.volume * fadeGain,
          });
        } else if (ov.start > time && ov.start - time <= 1.5) {
          syncElement({
            key: `ov:${ov.id}`,
            mediaId: ov.mediaId,
            kind: 'video',
            sourceTime: ov.in,
            speed,
            audible: false,
            gain: 0,
            prewarmOnly: true,
          });
        }
      }
    }

    // 3. Audio clips
    for (const a of project.audio) {
      const trackKey = `a${(a.track ?? 0) + 1}`;
      if (a.muted || isTrackMuted(trackKey) || a.volume <= 0) continue;
      const media = mediaById.get(a.mediaId);
      if (!media || !media.hasAudio) continue;
      const dur = getClipTimelineDuration(a);
      const end = getClipEnd(a);
      const speed = getClipSpeed(a);
      if (time >= a.start - 0.001 && time < end) {
        const localT = Math.max(0, time - a.start);
        const srcT = Math.min(a.out, a.in + localT * speed);
        const fadeGain = computeFadeGain(localT, dur, a.fadeIn, a.fadeOut);
        syncElement({
          key: `aud:${a.id}`,
          mediaId: a.mediaId,
          kind: 'audio',
          sourceTime: srcT,
          speed,
          audible: true,
          gain: a.volume * fadeGain,
          pan: a.pan ?? 0,
          eq: a.eq,
        });
      } else if (a.start > time && a.start - time <= 1.5) {
        syncElement({
          key: `aud:${a.id}`,
          mediaId: a.mediaId,
          kind: 'audio',
          sourceTime: a.in,
          speed,
          audible: false,
          gain: 0,
          prewarmOnly: true,
        });
      }
    }

    // Pause inactive entries and evict old stale elements
    const now = performance.now();
    for (const [key, entry] of this.entries.entries()) {
      if (!activeKeys.has(key) && !prewarmKeys.has(key)) {
        if (!entry.el.paused) entry.el.pause();
        if (entry.audioWired && this.audioCtx && entry.gainNode) {
          entry.gainNode.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);
        } else {
          entry.el.muted = true;
        }
        if (now - entry.lastUsedMs > 45_000 && this.entries.size > 24) {
          this.disposeEntry(entry);
          this.entries.delete(key);
        }
      }
    }
  }

  pauseAll(): void {
    for (const entry of this.entries.values()) {
      if (!entry.el.paused) entry.el.pause();
    }
  }

  private disposeEntry(entry: MediaNodeEntry): void {
    try {
      entry.el.pause();
      entry.el.removeAttribute('src');
      entry.el.load();
    } catch {
      // ignore
    }
  }
}

export const mediaCache = new MediaPlaybackCache();
