// Ready-made sound settings: voices for videos, rooms, and the effects of the mixer.
import type { AudioFx } from '@shared/types';

interface SoundPreset { id: string; name: string; fx: AudioFx }
export const SOUND_PRESETS: SoundPreset[] = [
  { id: 'natural', name: 'Natural', fx: {} },
  { id: 'clear', name: 'Clear voice', fx: { voice: 0.6, denoise: 0.3 } },
  { id: 'podcast', name: 'Podcast', fx: { voice: 0.8, denoise: 0.3, bass: 2, compressor: 0.5 } },
  { id: 'noisy', name: 'Noisy place', fx: { voice: 0.5, denoise: 0.85 } },
  { id: 'warm', name: 'Warm', fx: { bass: 3, treble: -2, compressor: 0.3 } },
  { id: 'punchy', name: 'Punchy', fx: { bass: 4, treble: 3, compressor: 0.6 } },
  { id: 'room', name: 'Small room', fx: { reverb: 0.2 } },
  { id: 'hall', name: 'Large hall', fx: { reverb: 0.6 } },
  { id: 'echo', name: 'Echo', fx: { echo: 0.5 } },
  { id: 'telephone', name: 'Telephone', fx: { preset: 'telephone' } },
  { id: 'radio', name: 'Old radio', fx: { preset: 'radio' } },
  { id: 'megaphone', name: 'Megaphone', fx: { preset: 'megaphone' } },
  { id: 'underwater', name: 'Underwater', fx: { preset: 'underwater' } },
  { id: 'robot', name: 'Robot', fx: { preset: 'robot' } },
  { id: 'deep', name: 'Deep voice', fx: { pitch: -4 } },
  { id: 'high', name: 'High voice', fx: { pitch: 5 } },
];

const plain = (fx: AudioFx | undefined) => JSON.stringify(Object.entries(fx ?? {}).filter(([, v]) => v !== 0 && v !== undefined && v !== 'none').sort(([a], [b]) => (a < b ? -1 : 1)));
export const presetOf = (fx: AudioFx | undefined): string | null => SOUND_PRESETS.find((s) => plain(s.fx) === plain(fx))?.id ?? null;
