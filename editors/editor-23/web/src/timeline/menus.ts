// Right-click menus for clips, cuts, markers, the ruler, empty space and track headers.
import {
  ArrowLeftToLine, ArrowRightToLine, AudioLines, Blend, ClipboardPaste, Copy, CopyPlus, Eye, EyeOff, Flag, Focus, Gauge, Layers,
  Lock, LockOpen, Mic, Music, Pencil, Repeat, Replace, Scissors, Snowflake, SquareDashedMousePointer, Trash2, Type, Volume2, VolumeX, WandSparkles, X,
} from 'lucide-react';
import { useEditor } from '../state/store.ts';
import {
  allItems, deleteItems, fadeTargets, fillGroup, findItem, isLockedKey, isTimed, itemEnd, maxTransition, moveItem, removeMarker, replaceMedia,
  setTrackFlag, setTransition, trimItem,
} from '../state/ops.ts';
import type { Found } from '../state/ops.ts';
import { clipDuration, clipEnd, projectDuration, speedOf } from '../../../shared/timeline.ts';
import { TRANSITION_TYPES } from '../../../shared/types.ts';
import type { Clip, Keyframes, MediaItem, TrackFlags, TransitionType } from '../../../shared/types.ts';
import { keyLabel } from '../shortcuts.ts';
import { openTidy } from '../ui/dialogs/TidyDialog.tsx';
import { usable } from '../ui/edit.ts';
import { plural } from '../ui/format.ts';
import { applyEverywhere, copySettings, openPasteSettings, removeSync, syncBySound, syncChoice, togglePunch } from '../ui/inspector/actions.ts';
import type { SettingGroup } from '../state/ops.ts';
import * as cmd from './commands.ts';
import { shortDuration, timecode } from './format.ts';
import type { MenuItem } from './uiStore.ts';

const state = () => useEditor.getState();
const sep: MenuItem = { separator: true };

export const TRANSITION_NAMES: Record<TransitionType, string> = {
  dissolve: 'Dissolve', fadeBlack: 'Fade through black', fadeWhite: 'Fade through white', wipeLeft: 'Wipe left', wipeRight: 'Wipe right',
  wipeUp: 'Wipe up', wipeDown: 'Wipe down', slideLeft: 'Slide left', slideRight: 'Slide right', slideUp: 'Slide up', slideDown: 'Slide down',
  zoom: 'Zoom', circle: 'Circle', blur: 'Blur', spin: 'Spin', whip: 'Whip pan', glitch: 'Glitch',
};

const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

const clipboardItems = (time: number): MenuItem[] => [
  { label: 'Paste here', icon: ClipboardPaste, shortcut: keyLabel('mod', 'V'), disabled: !state().clipboard.length, onSelect: () => cmd.paste(time) },
];

function transitionSubmenu(clipId: string): MenuItem[] {
  const current = state().project?.clips.find((c) => c.id === clipId)?.transition?.type;
  return TRANSITION_TYPES.map((type) => ({ label: TRANSITION_NAMES[type], checked: current === type, onSelect: () => cmd.addTransition(type, clipId) }));
}

export function transitionMenu(clipId: string): MenuItem[] {
  const p = state().project!;
  const tr = p.clips.find((c) => c.id === clipId)?.transition;
  const max = maxTransition(p, clipId);
  return [
    { label: 'Change transition', icon: Blend, submenu: transitionSubmenu(clipId) },
    {
      label: 'Length', submenu: [0.25, 0.5, 1, 1.5, 2].map((d) => ({
        label: shortDuration(d), disabled: d > max + 1e-6, checked: !!tr && Math.abs(tr.duration - d) < 0.01,
        onSelect: () => state().apply('Transition length', (x) => setTransition(x, clipId, { type: tr?.type ?? 'dissolve', duration: d })),
      })),
    },
    {
      label: 'Use on every cut', onSelect: () => state().apply('Transitions on all cuts', (d) => {
        for (const c of d.clips) {
          const m = maxTransition(d, c.id);
          if (m > 0 && tr) setTransition(d, c.id, { type: tr.type, duration: Math.min(tr.duration, m) });
        }
      }),
    },
    sep,
    { label: 'Remove transition', icon: X, shortcut: keyLabel('del'), danger: true, onSelect: () => cmd.removeTransition(clipId) },
    { label: 'Remove all transitions', danger: true, onSelect: () => state().apply('Remove all transitions', (d) => d.clips.forEach((c) => c.transition && setTransition(d, c.id, null))) },
  ];
}

export function markerMenu(id: string, rename: () => void): MenuItem[] {
  const colors = [['Green', '#3ecf8e'], ['Yellow', '#ffc53d'], ['Red', '#ff4d5e'], ['Blue', '#4da3ff'], ['Purple', '#b387ff']];
  return [
    { label: 'Rename…', icon: Pencil, onSelect: rename },
    {
      label: 'Colour', submenu: colors.map(([label, color]) => ({
        label, onSelect: () => state().apply('Marker colour', (d) => void (d.markers!.find((m) => m.id === id)!.color = color)),
      })),
    },
    sep,
    { label: 'Remove marker', icon: Trash2, danger: true, onSelect: () => state().apply('Remove marker', (d) => removeMarker(d, id)) },
    { label: 'Remove all markers', danger: true, onSelect: () => state().apply('Remove markers', (d) => void (d.markers = [])) },
  ];
}

export function rulerMenu(time: number): MenuItem[] {
  const { inPoint, outPoint } = state();
  const range = inPoint !== null && outPoint !== null;
  return [
    { label: 'Add marker here', icon: Flag, shortcut: 'M', onSelect: () => cmd.toggleMarker(time) },
    sep,
    { label: 'Set in point here', shortcut: 'I', onSelect: () => cmd.setInPoint(time) },
    { label: 'Set out point here', shortcut: 'O', onSelect: () => cmd.setOutPoint(time) },
    { label: 'Clear range', shortcut: keyLabel('alt', 'X'), disabled: inPoint === null && outPoint === null, onSelect: () => cmd.clearRange() },
    sep,
    { label: 'Delete range and close the gap', icon: Trash2, disabled: !range, danger: true, onSelect: () => cmd.deleteRange(true) },
    { label: 'Lift range, leave the gap', disabled: !range, onSelect: () => cmd.deleteRange(false) },
  ];
}

export function emptyMenu(time: number, fit: () => void): MenuItem[] {
  const p = state().project!;
  const sorted = [...p.clips].sort((a, b) => a.start - b.start);
  const gaps = sorted.some((c, i) => c.start - (i ? clipEnd(sorted[i - 1]) : 0) > 0.5 / p.fps);
  return [
    ...clipboardItems(time),
    { label: 'Add title here', icon: Type, shortcut: 'T', onSelect: () => cmd.addTitleAtPlayhead(time) },
    { label: 'Add marker here', icon: Flag, shortcut: 'M', onSelect: () => cmd.toggleMarker(time) },
    sep,
    { label: 'Split all tracks here', icon: Scissors, onSelect: () => (state().seek(time), cmd.splitAtPlayhead(true)) },
    { label: 'Close gaps on the main track', disabled: !gaps, onSelect: cmd.closeMainGaps },
    { label: 'Tidy up pauses and filler words…', icon: WandSparkles, disabled: !p.clips.length, onSelect: openTidy },
    { label: 'Select all', icon: SquareDashedMousePointer, shortcut: keyLabel('mod', 'A'), onSelect: cmd.selectAll },
    {
      label: 'Select everything after this', onSelect: () => state().select(allItems(p).filter((f) => itemEnd(f) > time && !p.tracks?.[trackKeyOf(f)]?.locked).map((f) => f.item.id)),
    },
    sep,
    { label: 'Fit timeline', shortcut: keyLabel('shift', 'Z'), onSelect: fit },
  ];
}

const trackKeyOf = (f: Found) => (f.kind === 'clip' ? 'main' : f.kind === 'overlay' ? `overlay-${f.item.track}` : f.kind === 'audio' ? `audio-${f.item.track ?? 0}` : `${f.kind}s`);

function replaceSubmenu(found: Found): MenuItem[] {
  const { media, mediaOrder, magnetic } = state();
  const current = (found.item as Clip).mediaId;
  const fits = (m: MediaItem) => m.id !== current && m.status !== 'processing' && usable(m) && (found.kind === 'audio' ? m.hasAudio : m.type !== 'audio');
  const list = mediaOrder.map((id) => media[id]).filter((m) => m && fits(m)).slice(-14).reverse();
  if (!list.length) return [{ label: 'No other files in the library', disabled: true }];
  return list.map((m) => ({
    label: m.name,
    onSelect: () => state().apply('Replace media', (d) => void replaceMedia(d, state().media, found.item.id, m, magnetic)),
  }));
}

const SETTING_CHOICES: { label: string; groups: SettingGroup[]; pictureOnly?: boolean }[] = [
  { label: 'Colour and look', groups: ['color', 'look'], pictureOnly: true },
  { label: 'Effects', groups: ['effects'], pictureOnly: true },
  { label: 'Sound settings', groups: ['sound'] },
  { label: 'Size and position', groups: ['size', 'punch', 'motion'], pictureOnly: true },
  { label: 'Animation', groups: ['anim'], pictureOnly: true },
];

/** copy, paste and "use on all" for the settings of a clip or sound */
function settingItems(found: Found, many: boolean): MenuItem[] {
  const { settingsClipboard, selection } = state();
  const ids = many ? selection : [found.item.id];
  const spread = (scope: 'all' | 'file'): MenuItem[] => SETTING_CHOICES
    .filter((c) => found.kind !== 'audio' || !c.pictureOnly)
    .map((c) => ({ label: c.label, onSelect: () => applyEverywhere(found.item.id, scope, c.groups, c.label) }));
  return [
    { label: 'Copy settings', icon: WandSparkles, shortcut: keyLabel('alt', 'mod', 'C'), onSelect: () => copySettings([found.item.id]) },
    { label: 'Paste settings…', shortcut: keyLabel('alt', 'mod', 'V'), disabled: !settingsClipboard, onSelect: () => openPasteSettings(ids) },
    { label: 'Apply to all clips', disabled: many, submenu: many ? undefined : spread('all') },
    { label: 'Apply to all clips from this file', disabled: many, submenu: many ? undefined : spread('file') },
  ];
}

/** menu for one item; the item is already selected */
export function itemMenu(id: string, time: number, edit: (id: string) => void): MenuItem[] {
  const { project, media, selection, magnetic } = state();
  const found = project && findItem(project, id);
  if (!project || !found) return [];
  if (isLockedKey(project, trackKeyOf(found))) {
    return [{ label: 'This track is locked', disabled: true }, { label: 'Unlock track', icon: LockOpen, onSelect: () => state().apply('Unlock track', (d) => setTrackFlag(d, trackKeyOf(found), 'locked', false)) }];
  }
  const many = selection.length > 1 && selection.includes(id);
  const item = found.item;
  const inside = time > item.start + 0.5 / project.fps && time < itemEnd(found) - 0.5 / project.fps;
  const at = () => state().seek(time);
  const items: MenuItem[] = [
    { label: 'Split here', icon: Scissors, shortcut: 'S', disabled: !inside, onSelect: () => (at(), cmd.splitAtPlayhead()) },
    { label: 'Trim start to here', icon: ArrowRightToLine, shortcut: 'Q', disabled: !inside, onSelect: () => (at(), cmd.trimToPlayhead('start')) },
    { label: 'Trim end to here', icon: ArrowLeftToLine, shortcut: 'W', disabled: !inside, onSelect: () => (at(), cmd.trimToPlayhead('end')) },
    sep,
    { label: 'Copy', icon: Copy, shortcut: keyLabel('mod', 'C'), onSelect: () => void cmd.copySelection() },
    { label: 'Cut', shortcut: keyLabel('mod', 'X'), onSelect: cmd.cutSelection },
    ...clipboardItems(time),
    { label: 'Duplicate', icon: CopyPlus, shortcut: keyLabel('mod', 'D'), onSelect: cmd.duplicateSelection },
    sep,
  ];

  if (found.kind === 'title' || found.kind === 'caption') {
    items.push({ label: 'Edit text…', icon: Pencil, disabled: many, onSelect: () => edit(id) });
  }
  if (found.kind === 'title' || found.kind === 'shape' || found.kind === 'caption') {
    items.push({
      label: 'Length', submenu: [1, 2, 3, 5, 10].map((s) => ({
        label: plural(s, 'second'), onSelect: () => state().apply('Set length', (d) => trimItem(d, media, id, 'end', item.start + s, { magnetic })),
      })),
    });
    items.push({ label: 'Cover the whole video', onSelect: () => state().apply('Cover whole video', (d) => {
      const total = Math.max(...d.clips.map(clipEnd), ...d.audio.map(clipEnd), 1);
      const f = findItem(d, id)!;
      f.item.start = 0;
      (f.item as { end: number }).end = total;
    }), disabled: found.kind === 'caption' });
  }

  if (isTimed(found.kind)) {
    const clip = item as Clip;
    const m = media[clip.mediaId];
    const sound = !!clip.soundFrom || (!!m?.hasAudio && m.type !== 'image');
    const still = m?.type === 'image';
    if (!still) {
      items.push({
        label: 'Speed', icon: Gauge, submenu: SPEEDS.map((s) => ({
          label: s === 1 ? 'Normal (1×)' : `${s}×`, checked: Math.abs(speedOf(clip) - s) < 1e-3, onSelect: () => cmd.setClipSpeed(s),
        })),
      });
    } else {
      items.push({
        label: 'Show for', submenu: [1, 2, 3, 4, 6, 10].map((s) => ({
          label: plural(s, 'second'), onSelect: () => state().apply('Set length', (d) => trimItem(d, media, id, 'end', clip.start + s, { magnetic })),
        })),
      });
    }
    if (sound) {
      items.push({ label: clip.muted ? 'Unmute' : 'Mute', icon: clip.muted ? Volume2 : VolumeX, shortcut: keyLabel('shift', 'D'), onSelect: () => cmd.toggleMute() });
      items.push({
        label: 'Volume', submenu: [0, 0.25, 0.5, 0.75, 1, 1.5, 2].map((v) => ({
          label: `${v * 100}%`, checked: Math.abs(clip.volume - v) < 0.005,
          onSelect: () => state().apply('Volume', (d) => {
            for (const sid of many ? selection : [id]) {
              const f = findItem(d, sid);
              if (f && isTimed(f.kind)) {
                const c = f.item as Clip;
                c.volume = v;
                if (c.keyframes?.volume) delete c.keyframes.volume;
              }
            }
          }),
        })),
      });
    }
    if (found.kind !== 'audio' && sound && !clip.muted) items.push({ label: 'Detach audio', icon: AudioLines, shortcut: keyLabel('shift', 'A'), onSelect: () => cmd.detachSelectedAudio() });
    if (found.kind !== 'audio' && m?.type === 'video') items.push({ label: 'Freeze frame here', icon: Snowflake, shortcut: keyLabel('shift', 'F'), disabled: !inside && Math.abs(time - clip.start) > 1e-3, onSelect: () => void cmd.freezeFrame(id, time) });
    if (found.kind === 'audio') {
      if ((found.item as { role?: string }).role !== 'voice') {
        items.push({ label: 'Fill the video with this music', icon: Repeat, onSelect: () => cmd.fillVideoWithMusic(id) });
      }
      const videoEnd = Math.max(0, ...project.clips.map(clipEnd), ...(project.overlays ?? []).map(clipEnd));
      if (videoEnd > clip.start && clipEnd(clip) > videoEnd + 0.01) {
        items.push({ label: 'End with the picture', icon: Music, onSelect: () => state().apply('Trim to video end', (d) => {
          trimItem(d, media, id, 'end', videoEnd, { magnetic });
          const c = findItem(d, id)!.item as Clip;
          if (!c.fadeOut) c.fadeOut = Math.min(1.5, clipDuration(c));
        }) });
      }
    }
    if (found.kind === 'clip') {
      const c = clip;
      const max = maxTransition(project, c.id);
      items.push(c.transition && max
        ? { label: 'Transition into this clip', icon: Blend, submenu: transitionMenu(c.id) }
        : { label: 'Add transition into this clip', icon: Blend, disabled: !max, shortcut: keyLabel('shift', 'T'), submenu: max ? transitionSubmenu(c.id) : undefined });
      items.push({ label: 'Move to overlay track', icon: Layers, onSelect: () => state().apply('Move to overlay track', (d) => moveItem(d, id, c.start, { magnetic, track: 'overlay' })) });
    } else if (found.kind === 'overlay') {
      items.push({ label: 'Move to main track', icon: Layers, onSelect: () => state().apply('Move to main track', (d) => moveItem(d, id, item.start, { magnetic, track: 'main' })) });
    }
    items.push({ label: 'Replace with', icon: Replace, disabled: many, submenu: many ? undefined : replaceSubmenu(found) });
    if (found.kind !== 'audio') {
      items.push({
        label: 'Punch in', icon: Focus, shortcut: 'U', checked: !!clip.punch,
        onSelect: () => togglePunch(many ? selection : [id]),
      });
    }
    const sync = syncChoice(project, many ? selection : [id]);
    if (sync) items.push({ label: 'Sync by sound', icon: Mic, onSelect: () => void syncBySound(sync.videos, sync.soundId, sync.soundItem) });
    if (clip.soundFrom) items.push({ label: 'Use the camera sound again', icon: Mic, onSelect: () => removeSync(clip.mediaId) });
    items.push(sep, ...settingItems(found, many), sep);
    // a looped bed is one piece of music: it fades at its two ends, not at every repeat
    const bed = fillGroup(project, id);
    const ends = bed.length > 1 ? [findItem(project, bed[0])!.item as Clip, findItem(project, bed[bed.length - 1])!.item as Clip] : null;
    if (ends ? ends[0].fadeIn > 0 || ends[1].fadeOut > 0 : clip.fadeIn > 0 || clip.fadeOut > 0) {
      items.push({ label: 'Remove fades', onSelect: () => state().apply('Remove fades', (d) => {
        const first = findItem(d, bed[0])!.item as Clip, last = findItem(d, bed[bed.length - 1])!.item as Clip;
        first.fadeIn = 0;
        last.fadeOut = 0;
        if (bed.length === 1) first.fadeOut = 0;
      }) });
    } else {
      items.push({ label: 'Fade in and out', onSelect: () => state().apply('Add fades', (d) => {
        if (bed.length > 1) {
          const first = findItem(d, bed[0])!.item as Clip, last = findItem(d, bed[bed.length - 1])!.item as Clip;
          first.fadeIn = Math.min(0.5, clipDuration(first) / 2);
          last.fadeOut = Math.min(1.5, clipDuration(last) / 2);
          return;
        }
        for (const edge of ['in', 'out'] as const) {
          for (const sid of fadeTargets(d, many ? selection : [id], edge)) {
            const f = findItem(d, sid);
            if (f && isTimed(f.kind)) {
              const c = f.item as Clip;
              c[edge === 'in' ? 'fadeIn' : 'fadeOut'] = Math.min(0.5, clipDuration(c) / 2);
            }
          }
        }
      }) });
    }
  }

  const keys = (item as { keyframes?: Keyframes }).keyframes;
  if (keys && Object.values(keys).some((l) => l?.length)) {
    items.push({ label: 'Remove all keyframes', onSelect: () => state().apply('Remove keyframes', (d) => void delete (findItem(d, id)!.item as Clip).keyframes) });
  }

  items.push(
    sep,
    { label: 'Mark as range', shortcut: 'X', onSelect: cmd.markSelection },
    sep,
    { label: many ? `Delete ${selection.length} items` : 'Delete', icon: Trash2, shortcut: keyLabel('del'), danger: true, onSelect: () => cmd.deleteSelection(true) },
    { label: 'Delete, leave the gap', shortcut: keyLabel('shift', 'del'), danger: true, onSelect: () => cmd.deleteSelection(false) },
  );
  return items;
}

export function keyframeMenu(id: string, keyTime: number): MenuItem[] {
  return [
    { label: `Keyframe at ${timecode(keyTime, state().project!.fps)}`, disabled: true },
    { label: 'Remove keyframe', icon: Trash2, danger: true, onSelect: () => state().apply('Remove keyframe', (d) => {
      const item = findItem(d, id)!.item as Clip;
      for (const [prop, list] of Object.entries(item.keyframes ?? {})) {
        const kept = list!.filter((k) => Math.abs(k.t - keyTime) > 1e-3);
        if (kept.length) (item.keyframes as Record<string, unknown>)[prop] = kept;
        else delete (item.keyframes as Record<string, unknown>)[prop];
      }
    }) },
  ];
}

export function volumeKeyMenu(id: string, index: number): MenuItem[] {
  return [
    { label: 'Remove volume keyframe', icon: Trash2, danger: true, onSelect: () => state().apply('Remove keyframe', (d) => {
      const item = findItem(d, id)!.item as Clip;
      item.keyframes!.volume!.splice(index, 1);
      if (!item.keyframes!.volume!.length) delete item.keyframes!.volume;
    }) },
    { label: 'Remove all volume keyframes', danger: true, onSelect: () => state().apply('Remove keyframes', (d) => void delete (findItem(d, id)!.item as Clip).keyframes!.volume) },
  ];
}

export function trackMenu(key: string, label: string, can: { mute: boolean; hide: boolean }): MenuItem[] {
  const p = state().project!;
  const flags: TrackFlags = p.tracks?.[key] ?? {};
  const toggle = (flag: keyof TrackFlags, name: string) => () => state().apply(name, (d) => setTrackFlag(d, key, flag, !flags[flag]));
  const members = allItems(p).filter((f) => trackKeyOf(f) === key).map((f) => f.item.id);
  return [
    { label, disabled: true },
    ...(can.mute ? [{ label: flags.muted ? 'Unmute track' : 'Mute track', icon: flags.muted ? Volume2 : VolumeX, onSelect: toggle('muted', 'Mute track') }] : []),
    ...(can.hide ? [{ label: flags.hidden ? 'Show track' : 'Hide track', icon: flags.hidden ? Eye : EyeOff, onSelect: toggle('hidden', 'Hide track') }] : []),
    { label: flags.locked ? 'Unlock track' : 'Lock track', icon: flags.locked ? LockOpen : Lock, onSelect: toggle('locked', 'Lock track') },
    sep,
    { label: 'Select everything on this track', disabled: !members.length || !!flags.locked, onSelect: () => state().select(members) },
    { label: 'Delete everything on this track', icon: Trash2, danger: true, disabled: !members.length || !!flags.locked, onSelect: () => {
      state().apply('Clear track', (d) => deleteItems(d, members, { magnetic: false }));
      state().select([]);
    } },
    ...(key === 'captions' ? [] : []),
    { label: `Video length ${timecode(projectDuration(p), p.fps)}`, disabled: true },
  ];
}
