// Recording the camera and the screen. Each becomes a file of its own, so they can be arranged freely afterwards.
import { create } from 'zustand';
import { importTo } from '../../edit/actions';
import { getProject, notify } from '../../state/store';
import { player } from '../../engine/player';
import { stored } from '../../ui';
import { Keeper, nextName, type Made } from './keep';
import { problemOf, unavailable, type Source } from './problems';

export type CaptureKind = 'camera' | 'screen';
export const captureSettings = stored('library.capture', { cameraId: '', micId: '', sound: true, withCamera: false, countdown: 3 });

type Phase = 'off' | 'opening' | 'ready' | 'countdown' | 'recording' | 'saving';
interface CaptureState {
  kind: CaptureKind; phase: Phase; count: number; problem: string | null; startedAt: number;
  /** For showing them live. */
  camera: MediaStream | null; screen: MediaStream | null;
  /** Files of the last recording. */
  done: { kind: CaptureKind; mediaId: string }[];
}
export const useCapture = create<CaptureState>()(() => ({ kind: 'camera', phase: 'off', count: 0, problem: null, startedAt: 0, camera: null, screen: null, done: [] }));
const set = useCapture.setState, get = useCapture.getState;

export const capturedSeconds = (): number => (get().phase === 'recording' ? (performance.now() - get().startedAt) / 1000 : 0);

let microphone: MediaStream | null = null, mix: AudioContext | null = null, countdown: ReturnType<typeof setTimeout> | undefined;
let recorders: { kind: CaptureKind; recorder: MediaRecorder; type: string; chunks: Blob[]; /** Has handed over everything. */ ended: Promise<void> }[] = [];
let kept: Keeper | null = null;

const stopTracks = (s: MediaStream | null) => s?.getTracks().forEach((t) => t.stop());
let turn = 0;
export function closeCapture(): void {
  turn++;
  clearTimeout(countdown);
  stopTracks(get().camera);
  stopTracks(get().screen);
  stopTracks(microphone);
  microphone = null;
  void mix?.close();
  mix = null;
  recorders = [];
  set({ phase: 'off', camera: null, screen: null, count: 0 });
}

class Outdated extends Error {}
/** Turns on what the kind of recording needs, so people see themselves before they start. */
export async function openCapture(kind: CaptureKind): Promise<boolean> {
  closeCapture();
  const { cameraId, micId, sound, withCamera } = captureSettings.get(), wantsCamera = kind === 'camera' || withCamera;
  const no = (kind === 'screen' && unavailable('screen')) || ((wantsCamera || sound) && unavailable(wantsCamera ? 'camera' : 'microphone')) || null;
  if (no) { set({ kind, problem: no }); return false; }
  set({ kind, phase: 'opening', problem: null, done: [] });
  let source: Source = kind;
  const mine = turn;
  /** Somebody may have changed their mind while the browser was asking. */
  const take = async (wanted: Promise<MediaStream>): Promise<MediaStream> => { const s = await wanted; if (mine === turn) return s; stopTracks(s); throw new Outdated(); };
  try {
    // The screen first: browsers want this right after a click.
    if (kind === 'screen') set({ screen: await take(navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: true })) });
    source = 'camera';
    if (wantsCamera) set({ camera: await take(navigator.mediaDevices.getUserMedia({ video: { ...(cameraId ? { deviceId: { ideal: cameraId } } : {}), width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } } })) });
    source = 'microphone';
    if (sound) microphone = await take(navigator.mediaDevices.getUserMedia({ audio: { ...(micId ? { deviceId: { ideal: micId } } : {}), echoCancellation: kind === 'screen', noiseSuppression: true } }));
    const { screen, camera } = get(), tracks = [...(screen?.getVideoTracks() ?? []), ...(camera?.getTracks() ?? []), ...(microphone?.getTracks() ?? [])];
    const sourceOf = (t: MediaStreamTrack): Source => (screen?.getTracks().includes(t) ? 'screen' : camera?.getTracks().includes(t) ? 'camera' : 'microphone');
    for (const t of tracks) t.addEventListener('ended', () => { if (mine === turn) lost(sourceOf(t)); });
    set({ phase: 'ready' });
    // One may have gone away while the browser was asking for the next.
    const gone = tracks.find((t) => t.readyState === 'ended');
    if (gone) lost(sourceOf(gone));
    return !gone;
  } catch (e) {
    if (mine !== turn) return false;
    closeCapture();
    set({ problem: problemOf(e, source) });
    return false;
  }
}

/** "Stop sharing" in the browser's own bar, or a cable that came off. What there is by then is kept. */
function lost(source: Source): void {
  const wasRecording = get().phase === 'recording';
  if (wasRecording) void stopCapture(); else closeCapture();
  if (source === 'screen') return;
  const text = `The ${source} was disconnected.${wasRecording ? ' What was recorded until then is kept.' : ''}`;
  set({ problem: text });
  if (wasRecording) notify({ kind: 'error', key: 'recording-ended', text });
}

export async function startCapture(): Promise<void> {
  if (get().phase !== 'ready' && !(await openCapture(get().kind))) return;
  player.pause();
  const tick = (count: number) => {
    if (count <= 0) { begin(); return; }
    set({ phase: 'countdown', count });
    countdown = setTimeout(() => tick(count - 1), 1000);
  };
  tick(captureSettings.get().countdown);
}
export function cancelCaptureCountdown(): void { clearTimeout(countdown); set({ phase: 'ready', count: 0 }); }

const FORMATS = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const captureFormat = (): string => FORMATS.find((f) => MediaRecorder.isTypeSupported(f)) ?? '';

/** Sound of the shared window together with the voice. */
function mixed(...streams: (MediaStream | null)[]): MediaStreamTrack[] {
  const heard = streams.filter((s) => s !== null && s.getAudioTracks().length > 0) as MediaStream[];
  if (heard.length < 2) return heard.flatMap((s) => s.getAudioTracks());
  mix = new AudioContext();
  const out = mix.createMediaStreamDestination();
  for (const s of heard) mix.createMediaStreamSource(s).connect(out);
  return out.stream.getAudioTracks();
}

/** Chrome hands over an MP4 only up to its last key frame. Without one every second, a crash would cost several seconds. */
const QUALITY = { videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000, videoKeyFrameIntervalDuration: 1000 };
function begin(): void {
  const { camera, screen } = get(), mimeType = captureFormat();
  const record = (kind: CaptureKind, video: MediaStream, sound: MediaStreamTrack[]) => {
    const recorder = new MediaRecorder(new MediaStream([...video.getVideoTracks(), ...sound]), { ...(mimeType ? { mimeType } : {}), ...QUALITY });
    const file = recorders.length, chunks: Blob[] = [], type = (recorder.mimeType || mimeType).split(';')[0] || 'video/webm';
    recorder.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      kept?.add(file, [e.data], get().phase === 'recording' ? { seconds: capturedSeconds() } : {});
    };
    recorder.onerror = () => { set({ problem: 'The recording stopped by itself. What was recorded until then is kept.' }); void stopCapture(); };
    // It also ends by itself when everything it records has ended.
    const ended = new Promise<void>((resolve) => { recorder.onstop = () => { resolve(); if (recorders[file]?.recorder === recorder) void stopCapture(); }; });
    recorders.push({ kind, recorder, type, chunks, ended });
  };
  recorders = [];
  try {
    // The voice goes with the face; without a camera it goes with the screen.
    if (screen) record('screen', screen, camera ? screen.getAudioTracks() : mixed(screen, microphone));
    if (camera) record('camera', camera, microphone?.getAudioTracks() ?? []);
    for (const r of recorders) r.recorder.start(1000);
  } catch (e) {
    closeCapture();
    set({ problem: `The recording did not start. ${e instanceof Error ? e.message : ''}`.trim() });
    return;
  }
  const p = getProject();
  kept = Keeper.begin({ projectId: p?.id, projectName: p?.name, files: recorders.map(({ kind, type }) => ({ kind, type })) });
  set({ phase: 'recording', count: 0, startedAt: performance.now() });
}

/** A recorder that does not answer must not hold up what it has handed over already. */
const PATIENCE = 5000;
export async function stopCapture(): Promise<void> {
  if (get().phase !== 'recording') return;
  const keeper = kept, seconds = capturedSeconds();
  set({ phase: 'saving' });
  const made = (await Promise.all(recorders.map(async ({ kind, recorder, type, chunks, ended }): Promise<Made> => {
    if (recorder.state !== 'inactive') recorder.stop();
    await Promise.race([ended, new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
    return { kind, file: new File(chunks, nextName(kind, type), { type }) };
  }))).filter((m) => m.file.size > 0);
  kept = null;
  closeCapture();
  if (!made.length) { void keeper?.forget(); set({ problem: 'Nothing was recorded.' }); return; }
  keeper?.note({ seconds, finished: true });
  set({ phase: 'saving' });
  const adding = importTo(made.map((m) => m.file));
  void keeper?.settle(made);
  const items = await adding;
  set({ phase: 'off', done: made.flatMap(({ kind, file }) => { const m = items.find((x) => x.name === file.name); return m && kind !== 'voice' ? [{ kind, mediaId: m.id }] : []; }) });
}
export const forgetDone = (): void => set({ done: [] });
