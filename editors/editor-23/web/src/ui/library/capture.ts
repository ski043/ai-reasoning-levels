// Recording with the browser: microphone, camera and screen.

export function pickMime(kind: 'audio' | 'video'): string {
  const wanted =
    kind === 'audio'
      ? ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
      : ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
  return wanted.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

export interface Take {
  /** ends the recording; one file's worth for every part */
  stop(): Promise<Blob[]>;
  pause(): void;
  resume(): void;
  /** goes on in a new file: what was recorded so far is complete in itself */
  split(): void;
  /** bytes in the part being recorded */
  size(): number;
}

/** what a video of this size needs to look good */
function videoRate(stream: MediaStream): number {
  const { width = 1920, height = 1080 } = stream.getVideoTracks()[0]?.getSettings() ?? {};
  return width * height > 2_200_000 ? 16_000_000 : width * height > 1_000_000 ? 8_000_000 : 5_000_000;
}

/** `onData` gets every piece as it arrives, about one a second, so that it can be kept */
export function startTake(stream: MediaStream, kind: 'audio' | 'video', onData?: (piece: Blob, part: number) => void): Take {
  const mimeType = pickMime(kind);
  const options = { ...(mimeType ? { mimeType } : {}), videoBitsPerSecond: videoRate(stream), audioBitsPerSecond: 192_000 };
  const parts: Promise<Blob>[] = [];
  let current!: MediaRecorder;
  let bytes = 0;
  const begin = () => {
    const part = parts.length;
    const recorder = new MediaRecorder(stream, options);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      if (recorder === current) bytes += e.data.size;
      onData?.(e.data, part);
    };
    const whole = new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType }));
      recorder.onerror = () => reject(new Error('Recording failed'));
    });
    void whole.catch(() => {});
    parts.push(whole);
    current = recorder;
    bytes = 0;
    recorder.start(1000);
  };
  begin();
  return {
    stop() {
      if (current.state !== 'inactive') current.stop();
      return Promise.all(parts);
    },
    pause() {
      if (current.state === 'recording') current.pause();
    },
    resume() {
      if (current.state === 'paused') current.resume();
    },
    split() {
      if (current.state !== 'recording') return;
      // the next one is running before this one ends, so that nothing falls between them
      const old = current;
      begin();
      old.stop();
    },
    size: () => bytes,
  };
}

export const extensionFor = (type: string) => (type.includes('mp4') ? (type.startsWith('audio') ? 'm4a' : 'mp4') : 'webm');

/** `part` numbers the files of a recording that was long enough to need more than one */
export function takeFile(label: string, blob: Blob, now = new Date(), part?: number): File {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())} ${p(now.getHours())}.${p(now.getMinutes())}.${p(now.getSeconds())}`;
  return new File([blob], `${label} ${stamp}${part ? ` part ${part}` : ''}.${extensionFor(blob.type)}`, { type: blob.type });
}

/** why nothing can be recorded on this page, or null when it can */
export function captureBlocked(): string | null {
  if (typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined') return null;
  if (!window.isSecureContext) {
    return 'Recording needs a secure address. Open the editor at http://localhost on the computer it runs on, or over https. Everything else works here.';
  }
  return 'This browser cannot record. Use a current Chrome, Edge or Safari.';
}

export function stopStream(stream: MediaStream | null | undefined): void {
  stream?.getTracks().forEach((t) => t.stop());
}

export function captureError(e: unknown, what: string): string {
  const name = (e as DOMException)?.name;
  if (name === 'NotAllowedError') return `The browser was not allowed to use the ${what}. Allow it in the address bar and try again.`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return `No ${what} was found on this computer.`;
  if (name === 'NotReadableError') return `The ${what} is in use by another app.`;
  return `The ${what} could not be started.`;
}

/** a peak below this for long enough means the microphone delivers nothing */
export const SILENT = 0.002;

/** 0..1 loudness of a stream, for a live meter */
export function levelMeter(stream: MediaStream): { read(): number; close(): void } {
  const ctx = new AudioContext();
  void ctx.resume();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const data = new Float32Array(analyser.fftSize);
  return {
    read() {
      analyser.getFloatTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v));
      return Math.min(1, peak);
    },
    close() {
      void ctx.close();
    },
  };
}
