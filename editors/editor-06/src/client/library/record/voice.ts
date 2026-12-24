// Voice-over: counts down, plays the video and records the microphone. The recording becomes a file and a clip that
// starts where the playhead was.
import { create } from 'zustand';
import { frameToTime } from '@shared/timing';
import { importTo, lastFrame } from '../../edit/actions';
import { isEmptyProject } from '../../edit/ops';
import { player } from '../../engine/player';
import { deleteMedia } from '../../state/media';
import { getMedia, getProject, notify, useEditor } from '../../state/store';
import { stored } from '../../ui';
import { stopListening } from '../common/listen';
import { Keeper, nextName, SHORTEST } from './keep';
import { Microphone } from './microphone';
import { isAllowed, problemOf, unavailable } from './problems';
import { from, pcmOf, wavOf } from './wav';

export const voiceSettings = stored('library.voice', { deviceId: '', clean: true, monitor: false, countdown: 3, muteVideo: false });

type Phase = 'off' | 'opening' | 'ready' | 'countdown' | 'recording' | 'saving';
interface VoiceState { phase: Phase; /** The microphone does not answer. */ slow: boolean; /** Seconds left. */ count: number; problem: string | null; /** The last recording of this session. */ last: { mediaId: string; time: number } | null }
export const useVoice = create<VoiceState>()(() => ({ phase: 'off', slow: false, count: 0, problem: null, last: null }));
const set = useVoice.setState, phase = () => useVoice.getState().phase;

const PATIENCE = 4000;
let mic: Microphone | null = null;
export const micLevel = (): number => mic?.level() ?? 0;

// ---------------------------------------------------------------- the microphone

let opening: Promise<boolean> | null = null, turn = 0;
/** Opens it once, however many ask at the same time. */
export function openMic(): Promise<boolean> {
  if (mic) return Promise.resolve(true);
  if (opening) return opening;
  const mine = (opening = openNow(++turn).finally(() => { if (opening === mine) opening = null; }));
  return mine;
}
async function openNow(mine: number): Promise<boolean> {
  const no = unavailable('microphone');
  if (no) { set({ problem: no }); return false; }
  set({ phase: 'opening', problem: null, slow: false });
  // A phone that lies in another room, or a question of the browser that nobody noticed.
  const patience = setTimeout(() => { if (mine === turn) set({ slow: true }); }, PATIENCE);
  const { deviceId, clean, monitor } = voiceSettings.get();
  try {
    const found = await Microphone.open({ deviceId, clean, monitor }).catch((e: unknown) => {
      // The chosen one is not connected any more.
      if (deviceId && e instanceof DOMException && e.name === 'OverconstrainedError') { voiceSettings.set((s) => ({ ...s, deviceId: '' })); return Microphone.open({ deviceId: '', clean, monitor }); }
      throw e;
    });
    if (mine !== turn) { found.close(); return false; }
    mic = found;
    mic.onEnded = () => lostMic(found);
    set({ phase: 'ready' });
    if (found.isGone) lostMic(found);
    return mic === found;
  } catch (e) {
    if (mine === turn) set({ phase: 'off', problem: problemOf(e, 'microphone') });
    return false;
  } finally {
    clearTimeout(patience);
    if (mine === turn) set({ slow: false });
  }
}
export function closeMic(): void {
  if (phase() === 'countdown' || phase() === 'recording' || phase() === 'saving') return;
  // One that is still being opened is not wanted any more either.
  turn++;
  opening = null;
  mic?.close();
  mic = null;
  set({ phase: 'off', slow: false });
}

/** Headphones went back into their box, a cable came off. What was said is kept, and the next take opens a microphone anew. */
function lostMic(lost: Microphone): void {
  if (mic !== lost) return;
  const wasRecording = phase() === 'recording';
  cancelCountdown();
  if (wasRecording) void stopVoice();
  const isKept = wasRecording && phase() === 'saving', text = `The microphone was disconnected.${isKept ? ' What was recorded until then is kept.' : ''}`;
  mic = null;
  lost.close();
  set({ problem: text, ...(phase() === 'saving' ? {} : { phase: 'off' }) });
  if (!watched) notify({ kind: 'error', key: 'recording-ended', text });
}

let watched = false;
/** The microphone is only on while its panel is open or something is recorded. It never makes the browser ask by itself. */
export async function watchMic(on: boolean): Promise<void> {
  watched = on;
  if (!on) closeMic();
  else if (!mic && !unavailable('microphone') && await isAllowed('microphone') && watched) await openMic();
}

export async function changeVoice(patch: Partial<ReturnType<typeof voiceSettings.get>>): Promise<void> {
  voiceSettings.set((s) => ({ ...s, ...patch }));
  if (patch.monitor !== undefined) mic?.setMonitor(patch.monitor);
  if ((patch.deviceId !== undefined || patch.clean !== undefined) && (mic || opening)) { closeMic(); await openMic(); }
}

// ---------------------------------------------------------------- recording

interface Take {
  projectId: string; time: number; pcm: Int16Array<ArrayBuffer>[]; kept: Keeper; /** So many pieces are kept. */ sent: number;
  /** Times of the microphone's clock: when the video stood at `time`, and when the first sample was taken. */ zero: number; first: number;
  wasMuted: boolean; off(): void;
}
let take: Take | null = null, countdown: ReturnType<typeof setTimeout> | undefined;

/** Seconds recorded so far. */
export const recordedSeconds = (): number => (take && mic ? Math.max(0, mic.ctx.currentTime - take.zero) : 0);
/** Loudness of the recording so far, 0..1 per piece (about 23 a second). */
export const recordedLevels: number[] = [];

/** The R key: starts, or ends what runs. */
export async function recordKey(): Promise<void> {
  if (phase() === 'recording') await stopVoice();
  else if (phase() === 'countdown') cancelCountdown();
  else if (mic || await isAllowed('microphone')) await startVoice();
  // The browser asks first; then people see their level before they start.
  else await openMic();
}

export async function startVoice(): Promise<void> {
  if (!getProject() || !['off', 'opening', 'ready'].includes(phase()) || !(await openMic()) || phase() !== 'ready') return;
  stopListening();
  player.pause();
  const tick = (count: number) => {
    if (count <= 0) { begin(); return; }
    set({ phase: 'countdown', count });
    countdown = setTimeout(() => tick(count - 1), 1000);
  };
  tick(voiceSettings.get().countdown);
}
export function cancelCountdown(): void {
  if (phase() !== 'countdown') return;
  clearTimeout(countdown);
  set({ phase: 'ready', count: 0 });
}

/** Pieces of the recording that are stored together, about half a second. */
const TOGETHER = 12;
/** Samples from before the video started, with what the devices are late. */
const early = (t: Take, m: Microphone): number => Math.max(0, Math.round((t.zero + m.delay - t.first) * m.ctx.sampleRate));
const samplesIn = (parts: Int16Array[]) => parts.reduce((n, x) => n + x.length, 0);
/** Stores what has come in since the last time. */
function keep(t: Take, m: Microphone, finished = false): void {
  const rate = m.ctx.sampleRate, skip = early(t, m), seconds = Math.max(0, samplesIn(t.pcm) - skip) / rate;
  t.kept.add(0, t.pcm.slice(t.sent), { seconds, finished, files: [{ kind: 'voice', type: 'audio/wav', rate, skip }] });
  t.sent = t.pcm.length;
}

function begin(): void {
  const p = getProject(), m = mic;
  if (!p || !m) { set({ phase: m ? 'ready' : 'off' }); return; }
  const frame = player.state.frame, end = lastFrame(p), plays = !isEmptyProject(p) && frame < end, { ctx } = m, time = frameToTime(frame, p.fps);
  const kept = Keeper.begin({ projectId: p.id, projectName: p.name, time, files: [{ kind: 'voice', type: 'audio/wav' }] });
  const mine: Take = { projectId: p.id, time, pcm: [], kept, sent: 0, zero: ctx.currentTime, first: ctx.currentTime, wasMuted: player.state.muted, off: () => {} };
  take = mine;
  recordedLevels.length = 0;
  m.onPiece = ({ at, samples }) => {
    if (!mine.pcm.length) mine.first = at;
    mine.pcm.push(pcmOf(samples));
    recordedLevels.push(samples.reduce((top, v) => Math.max(top, Math.abs(v)), 0));
    if (mine.pcm.length - mine.sent >= TOGETHER) keep(mine, m);
  };
  set({ phase: 'recording', count: 0, problem: null });
  if (!plays) return;
  if (voiceSettings.get().muteVideo) player.set({ muted: true });
  let moved = false;
  mine.off = player.subscribe((s) => {
    // Loading pictures and sound takes a moment. What counts is when the video really started to move.
    if (!moved && s.frame > frame) { moved = true; mine.zero = ctx.currentTime - (s.frame - frame) / p.fps; }
    // Somebody paused: that ends the recording too. At the end of the video people may go on talking.
    if (moved && !s.playing && s.frame < end - 1) void stopVoice();
  });
  player.play();
}

export async function stopVoice(): Promise<void> {
  const mine = take, m = mic;
  if (phase() !== 'recording' || !mine || !m) return;
  take = null;
  m.onPiece = null;
  mine.off();
  player.pause();
  player.set({ muted: mine.wasMuted });
  const pcm = from(mine.pcm, early(mine, m)), rate = m.ctx.sampleRate;
  if (samplesIn(pcm) < SHORTEST * rate) {
    void mine.kept.forget();
    set({ phase: 'ready', problem: 'Nothing was recorded.' });
    if (!watched) closeMic();
    return;
  }
  keep(mine, m, true);
  set({ phase: 'saving' });
  const p = getProject();
  if (p?.id === mine.projectId) player.seek(Math.round(mine.time * p.fps));
  const file = new File([wavOf(pcm, rate)], nextName('voice', 'audio/wav'), { type: 'audio/wav' });
  const adding = importTo([file], p?.id === mine.projectId ? { time: mine.time, mode: 'connect', pinned: false } : undefined);
  void mine.kept.settle([{ kind: 'voice', file }]);
  const [item] = await adding;
  set({ last: item ? { mediaId: item.id, time: mine.time } : null });
  if (phase() !== 'saving') return;
  set({ phase: mic ? 'ready' : 'off' });
  if (!watched) closeMic();
}

/** Takes the last recording away, file and clip. */
export function removeLast(): void {
  const { last } = useVoice.getState();
  if (last && getMedia(last.mediaId)) deleteMedia([last.mediaId]);
  set({ last: null });
}
export async function recordAgain(): Promise<void> {
  const { last } = useVoice.getState(), p = getProject();
  removeLast();
  if (last && p) player.seek(Math.round(last.time * p.fps));
  await startVoice();
}

/** Leaving the project ends a recording; what was said so far is kept as a file. */
useEditor.subscribe((s, before) => { if (s.project?.id !== before.project?.id && phase() !== 'off') { cancelCountdown(); void stopVoice().finally(closeMic); } });
