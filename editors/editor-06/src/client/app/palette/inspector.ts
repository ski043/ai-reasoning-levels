// The settings of the inspector, in the command search: chosen there, the inspector opens at that place.
import { SlidersHorizontal } from 'lucide-react';
import { playhead } from '../../edit/actions';
import { isTrackLocked, itemsAt, type Placed } from '../../edit/ops';
import { factsOf } from '../../inspector/model/facts';
import { tabsFor, type TabId } from '../../inspector/sections';
import { clearSelection, getProject, getSelectedItems, select, useEditor } from '../../state/store';
import { stored } from '../../ui';
import { shell } from '../Shell';
import type { Entry } from './entry';

interface Setting {
  label: string;
  /** Where it is, as in inspector/sections.tsx: the first one that the selected item has. */
  in: string[];
  /** Name of the control, when the section has several. */
  field?: string;
  also: string;
  /** Without one: what to select. */
  of?: 'title' | 'sound' | 'clip';
}

const SETTINGS: Setting[] = [
  { label: 'Opacity', in: ['place', 'strength'], field: 'Opacity', also: 'transparency transparent see through alpha' },
  { label: 'Size', in: ['place'], field: 'Size', also: 'scale zoom bigger smaller transform' },
  { label: 'Position', in: ['place'], field: 'Position X', also: 'move place transform x y' },
  { label: 'Rotation', in: ['place'], field: 'Rotation', also: 'rotate turn tilt angle transform' },
  { label: 'Blur the picture', in: ['place'], field: 'Blur', also: 'soft defocus censor' },
  { label: 'Round corners', in: ['corners'], also: 'radius rounding' },
  { label: 'Border', in: ['border'], also: 'outline stroke frame line' },
  { label: 'Shadow', in: ['shadow', 'text-shadow', 'sticker-shadow'], also: 'drop depth' },
  { label: 'Fill around the picture', in: ['backdrop'], also: 'background blurred bars letterbox black upright vertical' },
  { label: 'Mask', in: ['mask'], also: 'cutout shape circle hide part split' },
  { label: 'Green screen', in: ['chroma'], also: 'chroma key keying blue screen remove background transparent' },
  { label: 'Match to another shot', in: ['colour-bar'], field: 'Match to another shot', also: 'match colour color grade same look camera balance shots copy' },
  { label: 'Light and contrast', in: ['light'], also: 'exposure brightness highlights shadows whites blacks auto colour color correction grade' },
  { label: 'Colour and warmth', in: ['tone'], also: 'color saturation vibrance temperature tint hue white balance correction grade' },
  { label: 'Curves', in: ['curves'], also: 'color tone curve rgb red green blue contrast grade' },
  { label: 'Colour wheels', in: ['wheels'], also: 'color lift gamma gain grade' },
  { label: 'Colour table', in: ['table'], also: 'color lut cube' },
  { label: 'Scopes', in: ['scopes'], also: 'color histogram waveform vectorscope exposure measure levels skin' },
  { label: 'Effects on this clip', in: ['effects'], also: 'filters order strength' },
  { label: 'Speed and slow motion', in: ['speed'], also: 'fast time lapse ramp curve reverse duration' },
  { label: 'Start, end and length', in: ['timing'], also: 'duration time timecode trim' },
  { label: 'Animation', in: ['animation', 'text-animation'], also: 'animate in out entrance exit appear move bounce slide pop loop' },
  { label: 'Camera move', in: ['camera'], also: 'ken burns pan zoom slow photo' },
  { label: 'Keyframes', in: ['keyframes'], also: 'animate over time curve ease' },
  { label: 'Volume', in: ['level'], field: 'Volume in decibels', also: 'loudness gain level db decibel louder quieter sound audio', of: 'sound' },
  { label: 'Fade in and out', in: ['fades', 'plain-fades'], field: 'Fade in', also: 'fades black silence sound audio picture' },
  { label: 'Lower while people speak', in: ['duck'], also: 'duck ducking sidechain music background voice automatic volume', of: 'sound' },
  { label: 'Clean up a voice', in: ['voice'], also: 'noise reduction denoise hum wind enhance compressor even out speech', of: 'sound' },
  { label: 'Bass, middle and treble', in: ['sound-tone'], also: 'equaliser equalizer eq tone sound', of: 'sound' },
  { label: 'Reverb, echo and pitch', in: ['space'], also: 'room hall delay voice changer deeper higher', of: 'sound' },
  { label: 'Sound style', in: ['sound-preset'], also: 'telephone radio robot voice effect preset', of: 'sound' },
  { label: 'Left and right', in: ['space', 'level'], field: 'Left, right', also: 'pan balance stereo', of: 'sound' },
  { label: 'Font and text size', in: ['font'], also: 'typeface bold italic letters title', of: 'title' },
  { label: 'Alignment and line height', in: ['paragraph'], also: 'centre center left right letter space title text', of: 'title' },
  { label: 'Outline of the text', in: ['outline'], also: 'stroke border title', of: 'title' },
  { label: 'Glow of the text', in: ['glow'], also: 'neon shine light title', of: 'title' },
  { label: 'Colour gradient of the text', in: ['gradient'], also: 'color title', of: 'title' },
  { label: 'Box behind the text', in: ['text-box'], also: 'background title caption', of: 'title' },
  { label: 'Mark the spoken word', in: ['highlight'], also: 'karaoke highlight captions words title', of: 'title' },
];

/** Settings of the whole video, which the inspector shows while nothing is selected. `part`: the heading they stand under. */
const OF_THE_VIDEO: { label: string; part: string; also: string }[] = [
  { label: 'Chapters', part: 'Chapters', also: 'youtube timestamps list copy description table of contents' },
  { label: 'Volume and loudness of the video', part: 'Sound of the whole video', also: 'master main lufs youtube normalise normalize sound level check' },
];

const NEEDS = { title: 'Select a title first', sound: 'Select a sound first', clip: 'Select a clip first' };

/** One item, or the selected ones together, with the sections the inspector shows for them. */
interface Holder { ids: string[]; kind: string; places: Map<string, TabId> }

function holder(items: Placed[]): Holder {
  const facts = items.map((x) => factsOf(x, useEditor.getState().media));
  return {
    ids: items.map((x) => x.id), kind: [...new Set(facts.map((f) => f.family))].join('+'),
    places: new Map(tabsFor(facts).flatMap((t) => t.sections.map((s) => [s.id, t.id] as const))),
  };
}

/** What is selected comes first, then the clip under the playhead, then everything else there from front to back. */
function holders(): Holder[] {
  const p = getProject();
  if (!p) return [];
  const chosen = getSelectedItems(), here = itemsAt(p, playhead()).filter((x) => !isTrackLocked(p, x.track));
  return [...(chosen.length ? [chosen] : []), ...here.filter((x) => x.kind === 'clip').map((x) => [x]), ...here.filter((x) => x.kind !== 'clip').map((x) => [x])].map(holder);
}

export function inspectorSettings(): Entry[] {
  const all = holders();
  const ofTheVideo = !getProject() ? [] : OF_THE_VIDEO.map((s): Entry => ({
    id: `setting-video-${s.part}`, label: s.label, group: 'Setting of the video', detail: 'In the inspector', also: s.also, icon: SlidersHorizontal, opens: true,
    run: () => { clearSelection(); shell.setInspectorOpen(true); showSoon(`section[aria-label="${s.part}"]`); },
  }));
  return [...ofTheVideo, ...SETTINGS.map((s): Entry => {
    const h = all.find((x) => s.in.some((id) => x.places.has(id))), section = h && s.in.find((id) => h.places.has(id));
    return {
      id: `setting-${s.in[0]}-${s.field ?? ''}`, label: s.label, group: 'Setting of a clip', detail: 'In the inspector', also: s.also, icon: SlidersHorizontal, opens: true, disabled: !h, needs: NEEDS[s.of ?? 'clip'],
      run: () => { if (h && section) openSetting(h, section, s.field); },
    };
  })];
}

/** Selects the item, opens the inspector there and puts the focus on the setting. */
function openSetting(h: Holder, section: string, field?: string): void {
  if (h.ids.join() !== useEditor.getState().selection.ids.join()) select(h.ids, { linked: false });
  shell.setInspectorOpen(true);
  stored<Record<string, TabId>>('inspector.tabs', {}).set((tabs) => ({ ...tabs, [h.kind]: h.places.get(section)! }));
  showSoon(`[data-section="${section}"]`, field);
}

/** The inspector needs a moment to show something else. */
function showSoon(part: string, field?: string): void {
  let tries = 30;
  const look = () => { if (!showPart(part, field) && --tries) requestAnimationFrame(look); };
  requestAnimationFrame(look);
}

const CONTROL = 'input, button, [role="slider"], [role="switch"], [role="combobox"], [tabindex="0"]';
function showPart(selector: string, field?: string): boolean {
  const part = document.querySelector<HTMLElement>(selector);
  if (!part) return false;
  const head = part.querySelector<HTMLElement>('[aria-expanded]');
  if (head?.getAttribute('aria-expanded') === 'false' && !part.querySelector('[role="switch"][aria-checked="false"]')) head.click();
  requestAnimationFrame(() => {
    part.scrollIntoView({ block: 'start' });
    const named = field && [...part.querySelectorAll<HTMLElement>(CONTROL)].find((x) => x.getAttribute('aria-label') === field);
    (named || part.querySelector<HTMLElement>('header [role="switch"]') || head || part.querySelector<HTMLElement>(CONTROL))?.focus({ preventScroll: true });
  });
  return true;
}
