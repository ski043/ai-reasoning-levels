// Things that can be done to the selected clips (or the one under the playhead) without
// going through the inspector first. Used by the command palette.
import * as cmd from '../../timeline/commands.ts';
import type { Found, SettingGroup } from '../../state/ops.ts';
import { allItems, isTimed } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { clipDuration, clipEnd } from '../../../../shared/timeline.ts';
import type { AudioClip, Clip, Keyframe, Transform } from '../../../../shared/types.ts';
import { applyEverywhere, punchTargets } from '../inspector/actions.ts';
import { analysisOf } from '../inspector/Silence.tsx';
import { editEach } from '../inspector/common.tsx';
import { removeKeys } from '../props.ts';
import { pipTransform } from '../pip.ts';
import type { Corner } from '../pip.ts';

const clipOf = (f: Found) => f.item as Clip;
const toast = (text: string, tone?: 'success' | 'error') => useEditor.getState().toast(text, tone);

/** run on the selected videos and pictures, else the main clip under the playhead */
function onPictures(run: (ids: string[]) => void): void {
  const targets = punchTargets();
  if (!targets.length) return toast('Select a video clip or picture, or move the playhead over one, first.');
  const ids = targets.map((c) => c.id);
  useEditor.getState().select(ids);
  run(ids);
}

/** the same for everything that has sound */
function onSounds(run: (ids: string[], items: Found[]) => void): void {
  const { project, selection, playhead } = useEditor.getState();
  if (!project) return;
  let items = allItems(project).filter((f) => selection.includes(f.item.id) && cmd.hasSound(f));
  if (!items.length) items = allItems(project).filter((f) => f.kind === 'clip' && cmd.hasSound(f) && playhead >= f.item.start - 1e-6 && playhead < clipEnd(clipOf(f)) - 1e-6);
  if (!items.length) return toast('Select something with sound, or move the playhead over a clip with sound, first.');
  const ids = items.map((f) => f.item.id);
  useEditor.getState().select(ids);
  run(ids, items);
}

const layout = (label: string, patch: (c: Clip) => Partial<Transform>) =>
  onPictures((ids) => editEach(label, ids, (f) => void (clipOf(f).transform = { ...clipOf(f).transform, ...patch(clipOf(f)) })));

export const fitPicture = (fit: 'cover' | 'contain') => layout(fit === 'cover' ? 'Fill the frame' : 'Show the whole picture', () => ({ fit }));
export const mirrorPicture = () => layout('Mirror', (c) => ({ flipH: !c.transform?.flipH }));
export const flipPicture = () => layout('Flip', (c) => ({ flipV: !c.transform?.flipV }));

export function resetPicture(): void {
  onPictures((ids) =>
    editEach('Reset position and size', ids, (f) => {
      for (const prop of ['x', 'y', 'scale', 'rotation', 'opacity'] as const) removeKeys(f, prop);
      delete clipOf(f).transform;
    }),
  );
}

export function pictureInPicture(corner: Corner): void {
  const { media } = useEditor.getState();
  onPictures((ids) =>
    editEach('Picture in picture', ids, (f, d) => {
      const c = clipOf(f);
      for (const prop of ['x', 'y', 'scale'] as const) removeKeys(f, prop);
      c.transform = pipTransform(corner, d, media[c.mediaId], 0.32, c.transform);
    }),
  );
}

export const MOTIONS: { label: string; scale: [number, number]; x?: [number, number]; y?: [number, number] }[] = [
  { label: 'Slow zoom in', scale: [1, 1.18] },
  { label: 'Slow zoom out', scale: [1.18, 1] },
  { label: 'Pan left', scale: [1.16, 1.16], x: [0.065, -0.065] },
  { label: 'Pan right', scale: [1.16, 1.16], x: [-0.065, 0.065] },
  { label: 'Pan up', scale: [1.16, 1.16], y: [0.065, -0.065] },
  { label: 'Ken Burns', scale: [1.04, 1.24], x: [0.015, -0.04], y: [0.01, -0.025] },
];

/** animate the picture over the whole clip with two keyframes; null takes the motion away */
export function applyMotion(ids: string[], preset: (typeof MOTIONS)[number] | null): void {
  editEach(preset?.label ?? 'Remove motion', ids, (f, d) => {
    const c = clipOf(f);
    for (const prop of ['x', 'y', 'scale'] as const) removeKeys(f, prop);
    if (!preset) return;
    const end = Math.max(1 / d.fps, clipDuration(c) - 1 / d.fps);
    const pair = (from: number, to: number): Keyframe[] => [
      { t: 0, v: Math.round(from * 1e4) / 1e4, ease: 'linear' },
      { t: end, v: Math.round(to * 1e4) / 1e4, ease: 'linear' },
    ];
    const base = c.transform?.scale ?? 1;
    const x = c.transform?.x ?? 0.5, y = c.transform?.y ?? 0.5;
    const keys = (c.keyframes ??= {});
    keys.scale = pair(base * preset.scale[0], base * preset.scale[1]);
    if (preset.x) keys.x = pair(x + preset.x[0] * base, x + preset.x[1] * base);
    if (preset.y) keys.y = pair(y + preset.y[0] * base, y + preset.y[1] * base);
  });
}

export const motion = (preset: (typeof MOTIONS)[number] | null) => onPictures((ids) => applyMotion(ids, preset));

/** every sound at the same level: the highest peak of its file just below full scale */
export async function normalizeSounds(ids: string[]): Promise<void> {
  const { project } = useEditor.getState();
  if (!project) return;
  const gains: Record<string, number> = {};
  try {
    for (const f of allItems(project)) {
      if (!ids.includes(f.item.id)) continue;
      const c = f.item as AudioClip;
      // with a separate recording, that is what is heard
      const { peak } = await analysisOf(c.soundFrom?.mediaId ?? c.mediaId);
      if (peak > 0.001) gains[c.id] = Math.round(Math.min(2, 0.89 / peak) * 100) / 100;
    }
  } catch (e) {
    return toast(`Could not analyse the sound: ${(e as Error).message}`, 'error');
  }
  const found = Object.keys(gains);
  if (!found.length) return toast('This sound is silent, there is nothing to raise.');
  editEach('Normalize volume', found, (f) => {
    removeKeys(f, 'volume');
    clipOf(f).volume = gains[f.item.id];
  });
  toast(found.length === 1 ? `Volume set to ${Math.round(gains[found[0]] * 100)}%.` : `Levelled ${found.length} sounds.`, 'success');
}

export const normalizeVolume = () => onSounds((ids) => void normalizeSounds(ids));

/** the settings of one clip (selected, or under the playhead) for every other one */
export function spreadSettings(scope: 'all' | 'file', groups: SettingGroup[], what: string): void {
  const { project, selection, playhead } = useEditor.getState();
  if (!project) return;
  const chosen = allItems(project).filter((f) => selection.includes(f.item.id) && isTimed(f.kind));
  const under = project.clips.find((c) => playhead >= c.start - 1e-6 && playhead < clipEnd(c) - 1e-6);
  if (chosen.length > 1) return toast('Select just the one clip whose settings you want to use.');
  const id = chosen[0]?.item.id ?? under?.id;
  if (!id) return toast('Select the clip whose settings you want to use first.');
  applyEverywhere(id, scope, groups, what);
}

export function enhanceVoice(): void {
  onSounds((ids, items) => {
    const on = !items.every((f) => clipOf(f).audioFx?.voice);
    editEach('Enhance voice', ids, (f) => void (clipOf(f).audioFx = { ...clipOf(f).audioFx, voice: on }));
    toast(on ? 'Voice enhancement on.' : 'Voice enhancement off.', 'success');
  });
}

export function reduceNoise(): void {
  onSounds((ids, items) => {
    const on = !items.every((f) => clipOf(f).audioFx?.denoise);
    editEach(on ? 'Reduce noise' : 'Stop reducing noise', ids, (f) => void (clipOf(f).audioFx = { ...clipOf(f).audioFx, denoise: on ? 0.5 : 0 }));
    toast(on ? 'Noise reduction set to 50%. Adjust it under Audio.' : 'Noise reduction off.', 'success');
  });
}
