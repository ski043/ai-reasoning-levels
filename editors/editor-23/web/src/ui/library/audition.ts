// Listening to a sound file from its card, without opening anything.
import { create } from 'zustand';
import { api } from '../../api.ts';
import { player, useEditor } from '../../state/store.ts';
import { useUi } from '../uiStore.ts';

export const useAudition = create<{ id: string | null; at: number }>()(() => ({ id: null, at: 0 }));

let audio: HTMLAudioElement | null = null;
let url: string | null = null;
let frame = 0;

export function stopAudition(): void {
  cancelAnimationFrame(frame);
  if (audio) {
    audio.onended = audio.onerror = null;
    audio.pause();
    audio = null;
  }
  if (url) URL.revokeObjectURL(url);
  url = null;
  if (useAudition.getState().id !== null) useAudition.setState({ id: null, at: 0 });
}

/** the sound of the file as the server stores it, for formats the browser cannot play itself */
async function asWave(id: string): Promise<string> {
  const most = 48000 * 4 * 600; // ten minutes are enough to judge a file by
  const res = await fetch(api.mediaUrl(id, 'audio'), { headers: { range: `bytes=0-${most - 1}` } });
  if (!res.ok) throw new Error('This file cannot be played.');
  const pcm = await res.arrayBuffer();
  const head = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => head.setUint8(at + i, ch.charCodeAt(0)));
  text(0, 'RIFF');
  head.setUint32(4, 36 + pcm.byteLength, true);
  text(8, 'WAVEfmt ');
  [16, 1 | (2 << 16), 48000, 48000 * 4, 4 | (16 << 16)].forEach((v, i) => head.setUint32(16 + i * 4, v, true));
  text(36, 'data');
  head.setUint32(40, pcm.byteLength, true);
  return URL.createObjectURL(new Blob([head.buffer, pcm], { type: 'audio/wav' }));
}

/** play this file, or stop it when it is the one playing */
export function audition(id: string): void {
  const was = useAudition.getState().id;
  stopAudition();
  if (was === id) return;
  player.pause();
  const el = new Audio(api.mediaUrl(id, 'file'));
  const { volume, muted } = useUi.getState();
  el.volume = muted ? 0 : Math.min(1, volume);
  audio = el;
  useAudition.setState({ id, at: 0 });
  const failed = () => {
    if (audio !== el) return;
    stopAudition();
    useEditor.getState().toast('This file cannot be played here.', 'error');
  };
  let converted = false;
  const fallback = async () => {
    if (audio !== el) return;
    if (converted) return failed();
    converted = true;
    try {
      const wave = await asWave(id);
      if (audio !== el) return URL.revokeObjectURL(wave);
      url = wave;
      el.src = wave;
      await el.play();
    } catch {
      failed();
    }
  };
  el.onerror = () => void fallback();
  el.onended = () => stopAudition();
  el.play().catch((e) => {
    // a pause right after play is not an error
    if ((e as DOMException).name === 'NotSupportedError') void fallback();
  });
  const tick = () => {
    if (audio !== el) return;
    if (el.duration > 0 && Number.isFinite(el.duration)) useAudition.setState({ at: el.currentTime / el.duration });
    frame = requestAnimationFrame(tick);
  };
  frame = requestAnimationFrame(tick);
}

// playing the video ends the listening
useEditor.subscribe((s, before) => {
  if (s.playing && !before.playing) stopAudition();
});
