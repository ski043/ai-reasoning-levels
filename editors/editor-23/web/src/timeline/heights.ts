// How tall the video and sound tracks are: three presets, or a height dragged by hand per
// kind of track. Remembered in this browser.
import { create } from 'zustand';

export type SizedRow = 'main' | 'overlay' | 'audio';
export type Preset = 'small' | 'medium' | 'large';

export const PRESETS: Record<Preset, Record<SizedRow, number>> = {
  small: { main: 62, overlay: 36, audio: 34 },
  medium: { main: 84, overlay: 46, audio: 46 },
  // taller than medium can grow by itself, so that choosing it always makes the tracks bigger
  large: { main: 168, overlay: 84, audio: 96 },
};
export const PRESET_NAMES: Record<Preset, string> = { small: 'Small', medium: 'Medium', large: 'Large' };
export const HEIGHT_LIMITS: Record<SizedRow, [number, number]> = { main: [46, 220], overlay: [30, 160], audio: [28, 160] };

export interface Heights {
  preset: Preset;
  /** set by dragging a track; such a row neither shrinks nor grows by itself */
  custom: Partial<Record<SizedRow, number>>;
}

const KEY = 'rs:ui:track-heights';

function load(): Heights {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Heights> | null;
    if (v && v.preset && v.preset in PRESETS) return { preset: v.preset, custom: v.custom ?? {} };
  } catch {
    /* unreadable or blocked storage */
  }
  return { preset: 'medium', custom: {} };
}

export const useHeights = create<Heights>()(() => (typeof localStorage === 'undefined' ? { preset: 'medium', custom: {} } : load()));

function keep(next: Heights): void {
  useHeights.setState(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage full or blocked */
  }
}

export const setPreset = (preset: Preset) => keep({ preset, custom: {} });

export function setRowHeight(type: SizedRow, height: number): void {
  const [min, max] = HEIGHT_LIMITS[type];
  const now = useHeights.getState();
  keep({ preset: now.preset, custom: { ...now.custom, [type]: Math.round(Math.max(min, Math.min(max, height))) } });
}

export function resetRowHeight(type: SizedRow): void {
  const now = useHeights.getState();
  const custom = { ...now.custom };
  delete custom[type];
  keep({ preset: now.preset, custom });
}
