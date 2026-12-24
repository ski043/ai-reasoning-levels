import { newTape, type Tape } from './tape.ts';

/** Records a stream from a microphone, a camera or the screen into a file. */

const KINDS = {
  sound: ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'],
  // H.264 comes first: most computers can write it without slowing down.
  picture: ['video/webm;codecs=h264,opus', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'],
} as const;

export interface Recorder {
  /** Moment on the clock of the page at which the file begins. */
  startedAt: number;
  /** Name of the file, with the ending that fits. */
  name: string;
  tape: Tape;
  stop: () => Promise<Blob>;
}

export async function record(stream: MediaStream, kind: keyof typeof KINDS, title: string): Promise<Recorder> {
  const type = KINDS[kind].find((t) => MediaRecorder.isTypeSupported(t));
  const pixels = (() => { const s = stream.getVideoTracks()[0]?.getSettings(); return (s?.width ?? 1280) * (s?.height ?? 720); })();
  const recorder = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 192000, ...(kind === 'picture' ? { videoBitsPerSecond: Math.round(Math.min(40e6, Math.max(6e6, pixels * 6))) } : {}) });
  const parts: Blob[] = [];
  let tape: Tape | undefined;
  recorder.ondataavailable = (e) => { if (e.data.size > 0) { parts.push(e.data); tape?.add(e.data); } };
  const ended = new Promise<void>((resolve) => { recorder.addEventListener('stop', () => resolve(), { once: true }); });
  await new Promise<void>((resolve, reject) => {
    recorder.addEventListener('start', () => resolve(), { once: true });
    recorder.addEventListener('error', () => reject(new Error('The recording could not be started.')), { once: true });
    recorder.start(1000);
  });
  const mime = recorder.mimeType || type || '';
  const name = `${title}.${mime.includes('mp4') ? (kind === 'sound' ? 'm4a' : 'mp4') : mime.includes('ogg') ? 'ogg' : 'webm'}`;
  tape = newTape(name, mime.split(';')[0]);
  return {
    startedAt: performance.now(),
    name,
    tape,
    stop: async () => {
      if (recorder.state !== 'inactive') recorder.stop();
      await ended;
      return new Blob(parts, { type: mime.split(';')[0] });
    },
  };
}

export const canRecord = (): boolean => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
export const canRecordScreen = (): boolean => typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;

/** What to tell people when a device cannot be used. */
export function deviceProblem(error: unknown, what: 'microphone' | 'camera' | 'screen'): string {
  const name = (error as DOMException).name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return what === 'screen' ? 'Nothing was chosen, or the browser does not allow recording the screen.' : `The browser is not allowed to use the ${what}. Allow it next to the address, then try again.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} was found.`;
  if (name === 'NotReadableError') return `The ${what} is being used by another program.`;
  return `The ${what} cannot be used: ${(error as Error).message}`;
}

/** Tells how loud a stream is, from 0 to 1. */
export function meterOf(stream: MediaStream): { level: () => number; close: () => void } {
  const context = new AudioContext();
  void context.resume();
  const meter = context.createAnalyser();
  meter.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(meter);
  const samples = new Float32Array(meter.fftSize);
  return {
    level: () => {
      meter.getFloatTimeDomainData(samples);
      let peak = 0;
      for (const v of samples) peak = Math.max(peak, Math.abs(v));
      return Math.sqrt(Math.min(1, peak));
    },
    close: () => void context.close(),
  };
}
