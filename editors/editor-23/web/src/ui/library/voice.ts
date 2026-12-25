// Voice-over recording. It lives outside the components so that it keeps running while
// the user looks at another library tab.
import { create } from 'zustand';
import { projectDuration } from '../../../../shared/timeline.ts';
import { player, useEditor } from '../../state/store.ts';
import { confirmDialog } from '../common/Confirm.tsx';
import { useUi } from '../uiStore.ts';
import { SILENT, captureBlocked, captureError, levelMeter, startTake, stopStream, takeFile } from './capture.ts';
import type { Take } from './capture.ts';
import { keepTake, saveTake, startRecording } from './takes.ts';
import type { Recording } from './takes.ts';

interface VoiceState {
  phase: 'idle' | 'arming' | 'countdown' | 'recording' | 'saving';
  count: number;
  seconds: number;
  level: number;
  paused: boolean;
  /** the microphone has delivered nothing for a while */
  silent: boolean;
  error: string | null;
  deviceId: string;
  devices: { id: string; label: string }[];
  playWhile: boolean;
  mute: boolean;
}

export const useVoice = create<VoiceState>()(() => ({
  phase: 'idle', count: 3, seconds: 0, level: 0, paused: false, silent: false, error: null, deviceId: '', devices: [], playWhile: true, mute: true,
}));

/** so long without a sound while recording is worth a warning, ms */
const QUIET = 6000;

let stream: MediaStream | null = null;
let take: Take | null = null;
/** what has been recorded so far, safe in the browser's database */
let kept: Recording | null = null;
let meter: ReturnType<typeof levelMeter> | null = null;
let ticker: ReturnType<typeof setInterval> | undefined;
let startedAt = 0;
let pausedAt = 0;
let heardAt = 0;
let placeAt = 0;
let placeIn = '';
let run = 0;
let rateBefore = 1;
/** true when the video is running along with the take */
let rolling = false;
/** stops listening to the video that runs along */
let unfollow = () => {};

export async function listMicrophones(): Promise<void> {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    const devices = all.filter((d) => d.kind === 'audioinput' && d.deviceId).map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
    useVoice.setState({ devices });
  } catch {
    /* no device access: recording will report it */
  }
}

function release() {
  clearInterval(ticker);
  meter?.close();
  meter = null;
  stopStream(stream);
  stream = null;
  take = null;
}

/** the video's end, where it stops by itself and there may be more to say */
function atEnd(): boolean {
  const project = useEditor.getState().project;
  return !project || player.getState().time >= projectDuration(project) - 0.5 / project.fps;
}

function restorePlayback() {
  unfollow();
  if (rolling) {
    player.pause();
    player.setRate(rateBefore);
    rolling = false;
  }
  if (useVoice.getState().mute) player.setVolume(useUi.getState().muted ? 0 : useUi.getState().volume);
}

function tick() {
  const { phase, paused } = useVoice.getState();
  const now = performance.now();
  const level = meter?.read() ?? 0;
  if (level > SILENT || paused || phase !== 'recording') heardAt = now;
  useVoice.setState({
    level,
    seconds: take ? ((paused ? pausedAt : now) - startedAt) / 1000 : 0,
    silent: now - heardAt > QUIET,
  });
}

/** unplugged, or taken away by the system: what was said until now is kept */
function microphoneGone() {
  if (useVoice.getState().phase === 'recording') {
    void stopVoiceOver();
    useVoice.setState({ error: 'The microphone was disconnected, so the recording stopped. What you had said until then is kept.' });
    useEditor.getState().toast('The microphone was disconnected. The recording stopped and is being saved.', 'error');
  } else {
    drop();
    useVoice.setState({ error: 'The microphone was disconnected before the recording began.' });
  }
}

export async function startVoiceOver(): Promise<void> {
  if (useVoice.getState().phase !== 'idle') return;
  const blocked = captureBlocked();
  if (blocked) return useVoice.setState({ error: blocked });
  const mine = ++run;
  useVoice.setState({ phase: 'arming', error: null, seconds: 0, level: 0, paused: false, silent: false });
  try {
    const { deviceId } = useVoice.getState();
    const got = await navigator.mediaDevices.getUserMedia({
      audio: { deviceId: deviceId ? { ideal: deviceId } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: true },
    });
    if (mine !== run) return stopStream(got);
    stream = got;
  } catch (e) {
    useVoice.setState({ phase: 'idle', error: captureError(e, 'microphone') });
    return;
  }
  stream.getAudioTracks()[0]?.addEventListener('ended', () => {
    if (mine === run) microphoneGone();
  });
  void listMicrophones();
  meter = levelMeter(stream);
  player.pause();
  placeAt = useEditor.getState().playhead;
  placeIn = useEditor.getState().project?.id ?? '';
  heardAt = performance.now();
  ticker = setInterval(tick, 80);
  for (let count = 3; count > 0; count--) {
    useVoice.setState({ phase: 'countdown', count });
    await new Promise((r) => setTimeout(r, 800));
    if (mine !== run) return;
  }
  const { playWhile, mute } = useVoice.getState();
  if (mute) player.setVolume(0);
  kept = startRecording(placeIn, placeAt);
  take = startTake(stream!, 'audio', kept.sink('voice', 'Voice-over'));
  startedAt = performance.now();
  useVoice.setState({ phase: 'recording' });
  // at the very end there is nothing to talk over, and play() would jump back to the start
  const project = useEditor.getState().project;
  if (playWhile && project && placeAt < projectDuration(project) - 0.5 / project.fps) {
    rolling = true;
    // words spoken to a faster or slower picture would not fit it afterwards
    rateBefore = player.getState().rate;
    player.setRate(1);
    player.play();
    // stopping or starting the video by any means (Space, the play button) takes the take along
    unfollow = player.subscribe(({ playing }) => {
      const { paused } = useVoice.getState();
      if (!playing && !paused && !atEnd()) pauseVoiceOver(true);
      else if (playing && paused) pauseVoiceOver(false);
    });
  }
}

/** pause or go on; the video waits as well */
export function pauseVoiceOver(paused: boolean): void {
  const state = useVoice.getState();
  if (state.phase !== 'recording' || !take || state.paused === paused) return;
  // the state goes first: the video, stopped or started below, reports back
  useVoice.setState({ paused });
  if (paused) {
    take.pause();
    pausedAt = performance.now();
    if (rolling) player.pause();
  } else {
    take.resume();
    startedAt += performance.now() - pausedAt;
    if (rolling && !atEnd()) player.play();
  }
}

/** ends without keeping anything */
function drop(): void {
  run++;
  const recording = useVoice.getState().phase === 'recording';
  void kept?.discard();
  kept = null;
  void take?.stop().catch(() => {});
  if (recording) restorePlayback();
  release();
  useVoice.setState({ phase: 'idle', level: 0, seconds: 0, paused: false, silent: false });
}

/** Cancel before the recording runs; once it does, the user is asked before it is thrown away */
export function cancelVoiceOver(): void {
  if (useVoice.getState().phase !== 'recording') return drop();
  const mine = run;
  void confirmDialog({
    title: 'Discard this recording?',
    message: 'It goes on recording until you decide. A discarded recording cannot be brought back.',
    confirm: 'Discard',
    cancel: 'Keep recording',
    danger: true,
  }).then((ok) => {
    if (ok && mine === run) drop();
  });
}

export async function stopVoiceOver(): Promise<void> {
  if (useVoice.getState().phase !== 'recording' || !take) return drop();
  run++;
  const current = take;
  const at = placeAt;
  const into = placeIn;
  let recording = kept;
  kept = null;
  restorePlayback();
  useVoice.setState({ phase: 'saving', level: 0, paused: false, silent: false });
  let id: string;
  try {
    const [blob] = await current.stop();
    if (!blob?.size) throw new Error('Nothing was recorded.');
    const stored = recording ?? undefined;
    // from here the takes keeper has it
    recording = null;
    id = await keepTake([{ file: takeFile('Voice-over', blob), role: 'voice' }], into, at, stored);
  } catch (e) {
    void recording?.abandon();
    useEditor.getState().toast(e instanceof Error ? e.message : 'The recording could not be saved.', 'error');
    return;
  } finally {
    release();
    useVoice.setState({ phase: 'idle', seconds: 0 });
  }
  // safe in the browser now: the next take can begin while this one is uploaded
  await saveTake(id);
}
