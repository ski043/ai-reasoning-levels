// Which sections belong to what is selected, and in which tab. With several items these are the sections that fit all
// of them, and a few that are worth having for those they fit.
import type { ReactNode } from 'react';
import { isPicture, type Facts } from './model/facts';
import { BackdropPart, BorderPart, CornersPart, CropPart, ShadowPart } from './sections/Frame';
import { ColourBar, LightPart, LooksPart, TablePart, TonePart as ColourTonePart, WheelsPart } from './sections/Colour';
import { CurvesPart } from './sections/Curves';
import { ChromaPart, MaskPart } from './sections/Cutout';
import { EffectsPart } from './sections/Effects';
import { KeyframesPart } from './sections/Keyframes';
import { CameraPart, MotionPart } from './sections/Motion';
import { Place } from './sections/Place';
import { ScopesPart } from './sections/Scopes';
import { AreaPart, ShapePart } from './sections/Shape';
import { SpeedPart } from './sections/Speed';
import { TimingPart } from './sections/Timing';
import { BeatsPart } from './sound/Beats';
import { DuckPart } from './sound/Duck';
import { FadesPart } from './sound/Fades';
import { DetachRow, LevelPart, PresetPart as SoundPresetPart, SpacePart, TonePart, VoicePart } from './sound/Sound';
import { BoxPart, GlowPart, GradientPart, HighlightPart, OutlinePart, PresetPart, TextShadowPart } from './text/Style';
import { FontPart, ParagraphPart, WordsPart } from './text/Text';

export type TabId = 'text' | 'style' | 'picture' | 'colour' | 'effects' | 'motion' | 'sound';
export interface Section { id: string; view: ReactNode; /** Its place in the list of selected items, when it is not for all of them. */ only?: number[] }
export interface Tab { id: TabId; label: string; sections: Section[]; /** When some of the selected items are left out: which ones count. */ note?: string }

const is = (...families: Facts['family'][]) => (f: Facts) => families.includes(f.family);
const clip = is('clip'), shape = is('shape'), area = is('area'), layer = is('layer'), audio = is('audio');
const title = (f: Facts) => f.family === 'title' && !f.sticker, sticker = (f: Facts) => f.sticker;
const runs = (f: Facts) => f.video || f.family === 'audio', coloured = (f: Facts) => isPicture(f) || layer(f);
const visible = (f: Facts) => !audio(f) && !layer(f), sounds = (f: Facts) => f.sound;

/**
 * `all`: every selected item is like this. `some`: one is enough, and the section works on those that are.
 * `one`: only for a single item. `view` gets the items it is for.
 */
interface Need { tab: TabId; id: string; all?: (f: Facts) => boolean; some?: (f: Facts) => boolean; one?: boolean; /** Not when every item is like this. */ unless?: (f: Facts) => boolean; view(list: readonly Facts[]): ReactNode }
const SECTIONS: Need[] = [
  { tab: 'text', id: 'words', all: title, view: () => <WordsPart /> },
  { tab: 'text', id: 'font', all: title, view: () => <FontPart /> },
  { tab: 'text', id: 'paragraph', all: title, view: () => <ParagraphPart /> },
  { tab: 'style', id: 'title-preset', all: title, view: () => <PresetPart /> },
  { tab: 'style', id: 'outline', all: title, view: () => <OutlinePart /> },
  { tab: 'style', id: 'text-shadow', all: title, view: () => <TextShadowPart /> },
  { tab: 'style', id: 'text-box', all: title, view: () => <BoxPart /> },
  { tab: 'style', id: 'gradient', all: title, view: () => <GradientPart /> },
  { tab: 'style', id: 'glow', all: title, view: () => <GlowPart /> },
  { tab: 'style', id: 'highlight', all: title, view: () => <HighlightPart /> },

  { tab: 'picture', id: 'shape', all: shape, view: () => <ShapePart /> },
  { tab: 'picture', id: 'area', all: area, view: () => <AreaPart /> },
  { tab: 'picture', id: 'place', some: visible, view: (l) => <Place fit={l.every(isPicture)} flip={!l.some(is('title')) && !l.some(area)} blend={!l.some(area) && !l.some(clip)} blur={!l.some(area)} /> },
  { tab: 'picture', id: 'strength', all: layer, view: () => <Place opacityOnly /> },
  { tab: 'picture', id: 'crop', all: isPicture, view: () => <CropPart /> },
  { tab: 'picture', id: 'corners', all: isPicture, view: () => <CornersPart /> },
  { tab: 'picture', id: 'border', all: isPicture, view: () => <BorderPart /> },
  { tab: 'picture', id: 'shadow', all: (f) => isPicture(f) || shape(f), view: () => <ShadowPart /> },
  { tab: 'picture', id: 'sticker-shadow', all: sticker, view: () => <TextShadowPart /> },
  { tab: 'picture', id: 'backdrop', all: clip, view: () => <BackdropPart /> },
  { tab: 'picture', id: 'mask', all: isPicture, view: () => <MaskPart /> },

  { tab: 'colour', id: 'colour-bar', all: coloured, view: () => <ColourBar /> },
  { tab: 'colour', id: 'scopes', all: coloured, view: () => <ScopesPart /> },
  { tab: 'colour', id: 'looks', all: coloured, view: () => <LooksPart /> },
  { tab: 'colour', id: 'light', all: coloured, view: () => <LightPart /> },
  { tab: 'colour', id: 'tone', all: coloured, view: () => <ColourTonePart /> },
  { tab: 'colour', id: 'curves', all: coloured, view: () => <CurvesPart /> },
  { tab: 'colour', id: 'wheels', all: coloured, view: () => <WheelsPart /> },
  { tab: 'colour', id: 'table', all: coloured, view: () => <TablePart /> },

  { tab: 'effects', id: 'effects', all: (f) => coloured(f) || shape(f), view: () => <EffectsPart /> },
  { tab: 'effects', id: 'chroma', all: isPicture, view: () => <ChromaPart /> },

  { tab: 'sound', id: 'level', some: sounds, view: () => <LevelPart /> },
  { tab: 'sound', id: 'fades', all: sounds, view: (l) => <FadesPart sound picture={!l.every(audio)} /> },
  { tab: 'sound', id: 'duck', all: audio, view: () => <DuckPart /> },
  { tab: 'sound', id: 'sound-preset', some: sounds, view: () => <SoundPresetPart /> },
  { tab: 'sound', id: 'voice', some: sounds, view: () => <VoicePart /> },
  { tab: 'sound', id: 'sound-tone', some: sounds, view: () => <TonePart /> },
  { tab: 'sound', id: 'space', some: sounds, view: () => <SpacePart /> },
  { tab: 'sound', id: 'detach', all: (f) => isPicture(f) && f.sound, view: () => <DetachRow /> },

  { tab: 'motion', id: 'speed', all: runs, view: (l) => <SpeedPart sound={l.every((f) => f.sound)} video={l.some((f) => f.video)} one={l.length === 1} /> },
  { tab: 'motion', id: 'timing', all: () => true, view: (l) => <TimingPart movable={!l.some(clip)} music={l.every(audio)} runs={l.some(runs)} /> },
  { tab: 'motion', id: 'beats', all: audio, one: true, view: () => <BeatsPart /> },
  // Not for hidden areas: a cover that slides in would show what it hides.
  { tab: 'motion', id: 'animation', all: (f) => visible(f) && f.family !== 'title' && !area(f), view: (l) => <MotionPart shapes={l.every(shape)} /> },
  { tab: 'motion', id: 'text-animation', all: is('title'), view: () => <MotionPart text /> },
  { tab: 'motion', id: 'plain-fades', all: () => true, unless: sounds, view: () => <FadesPart sound={false} picture={false} /> },
  { tab: 'motion', id: 'camera', all: isPicture, view: () => <CameraPart /> },
  { tab: 'motion', id: 'keyframes', all: () => true, one: true, view: () => <KeyframesPart /> },
];

const ORDER: TabId[] = ['text', 'style', 'picture', 'colour', 'effects', 'motion', 'sound'], SOUND_FIRST: TabId[] = ['sound', 'motion'];
function labelOf(id: TabId, list: readonly Facts[]): string {
  if (id === 'motion' && list.every(audio)) return 'Timing';
  if (id === 'picture') return list.every(isPicture) ? 'Picture' : list.every(shape) ? 'Shape' : list.every(area) ? 'Area' : list.every(layer) ? 'Layer' : 'Place';
  return { text: 'Text', style: 'Style', colour: 'Colour', effects: 'Effects', motion: 'Motion', sound: 'Sound' }[id];
}

/** The places of the items a section is for; null when it does not belong here. */
function placesFor(s: Need, list: readonly Facts[]): number[] | null {
  if (s.one && list.length > 1) return null;
  if (s.unless && list.every(s.unless)) return null;
  if (s.all) return list.every(s.all) ? list.map((_, i) => i) : null;
  const places = list.flatMap((f, i) => (s.some!(f) ? [i] : []));
  return places.length ? places : null;
}

const WHICH: Partial<Record<TabId, string>> = { sound: 'with sound', picture: 'in the picture' };
export function tabsFor(list: readonly Facts[]): Tab[] {
  const sections = SECTIONS.flatMap((s) => {
    const places = placesFor(s, list);
    return places ? [{ tab: s.tab, section: { id: s.id, view: s.view(places.map((i) => list[i])), ...(places.length < list.length ? { only: places } : {}) } }] : [];
  });
  return (list.every(audio) ? SOUND_FIRST : ORDER).flatMap((id): Tab[] => {
    const own = sections.filter((s) => s.tab === id).map((s) => s.section), part = own.find((s) => s.only)?.only;
    return own.length ? [{ id, label: labelOf(id, list), sections: own, ...(part ? { note: `Changes the ${part.length} ${WHICH[id]}.` } : {}) }] : [];
  });
}
