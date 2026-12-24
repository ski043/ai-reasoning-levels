// The microphone: its level all the time, its samples while recording. The samples come from an audio worklet, because
// the recorders built into browsers compress the sound and do not say when it started.
const RATE = 48000;

/** Runs in the audio thread: sends one channel in pieces, with the time of the first sample. */
const WORKLET = `registerProcessor('rushes-recorder', class extends AudioWorkletProcessor {
  constructor() { super(); this.data = new Float32Array(2048); this.n = 0; this.at = 0; }
  process([input]) {
    const count = input.length ? input[0].length : 0;
    if (!count) return true;
    if (!this.n) this.at = currentTime;
    for (let i = 0; i < count; i++) { let v = 0; for (const c of input) v += c[i]; this.data[this.n++] = v / input.length; }
    if (this.n >= this.data.length) { this.port.postMessage({ at: this.at, samples: this.data }, [this.data.buffer]); this.data = new Float32Array(2048); this.n = 0; }
    return true;
  }
});`;

export interface MicOptions { deviceId: string; /** Takes noise and echo out, and evens out the level. */ clean: boolean; monitor: boolean }
export interface Piece { at: number; samples: Float32Array }

export class Microphone {
  onPiece: ((p: Piece) => void) | null = null;
  onEnded: (() => void) | null = null;
  private readonly wave: Float32Array<ArrayBuffer>;
  private constructor(readonly stream: MediaStream, readonly ctx: AudioContext, private readonly analyser: AnalyserNode, private readonly monitor: GainNode) {
    this.wave = new Float32Array(analyser.fftSize);
    stream.getAudioTracks()[0].addEventListener('ended', () => this.onEnded?.());
  }

  static async open(o: MicOptions): Promise<Microphone> {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { ...(o.deviceId ? { deviceId: { exact: o.deviceId } } : {}), echoCancellation: o.clean, noiseSuppression: o.clean, autoGainControl: o.clean },
    });
    try {
      const ctx = contextFor(), url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }));
      await ctx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
      await ctx.resume();
      const source = ctx.createMediaStreamSource(stream), node = new AudioWorkletNode(ctx, 'rushes-recorder', { numberOfOutputs: 0 });
      const analyser = ctx.createAnalyser(), monitor = ctx.createGain();
      analyser.fftSize = 2048;
      monitor.gain.value = o.monitor ? 1 : 0;
      source.connect(node);
      source.connect(analyser);
      source.connect(monitor).connect(ctx.destination);
      const mic = new Microphone(stream, ctx, analyser, monitor);
      node.port.onmessage = (e: MessageEvent<Piece>) => mic.onPiece?.(e.data);
      return mic;
    } catch (e) {
      stream.getTracks().forEach((t) => t.stop());
      throw e;
    }
  }

  setMonitor(on: boolean): void { this.monitor.gain.value = on ? 1 : 0; }
  /** It may go away while it is still being set up, before anybody listens for that. */
  get isGone(): boolean { return this.stream.getAudioTracks()[0].readyState === 'ended'; }
  /** Highest sample of the last moment, 0..1. */
  level(): number {
    this.analyser.getFloatTimeDomainData(this.wave);
    let top = 0;
    for (const v of this.wave) top = Math.max(top, Math.abs(v));
    return top;
  }
  /** Seconds between a sound in the room and its samples, plus what the speakers are late. */
  get delay(): number { return ((this.stream.getAudioTracks()[0].getSettings() as { latency?: number }).latency ?? 0) + (this.ctx.outputLatency || 0); }
  close(): void {
    this.onPiece = this.onEnded = null;
    this.stream.getTracks().forEach((t) => t.stop());
    void this.ctx.close();
  }
}

/** Not every browser can take a microphone at another rate than its own. */
function contextFor(): AudioContext {
  try { return new AudioContext({ sampleRate: RATE, latencyHint: 'interactive' }); } catch { return new AudioContext({ latencyHint: 'interactive' }); }
}
