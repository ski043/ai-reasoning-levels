// What the library offers, in the command search: chosen there, it does the same as a click in the library.
import { AudioLines, Blend, Palette, Shapes, Sparkles, SquareDashed, Type } from 'lucide-react';
import { SFX } from '@shared/audio';
import { EFFECTS, LOOKS, TITLE_PRESETS, TRANSITIONS } from '@shared/render';
import { getProject } from '../../state/store';
import { addEffect, addLayer, addSfx, addShape, addTitle, addTransition, applyLook, cutFor, pictureTargets } from '../../library/add';
import { LAYERS, SHAPE_CHOICES } from '../../library/catalogue/layers';
import { importedLooks, NO_LOOK } from '../../library/catalogue/looks';
import { ownStyles } from '../../library/catalogue/title-styles';
import { wordsFor } from '../../library/catalogue/words';
import type { Entry } from './entry';

/** The groups, which are also words to find all of a kind by. */
export const THINGS = ['Effect', 'Look', 'Transition', 'Title style', 'Shape', 'Layer', 'Sound effect'] as const;

export function things(): Entry[] {
  const p = getProject();
  if (!p) return [];
  const picture = { disabled: !pictureTargets().length, needs: 'Select a clip first' }, cut = { disabled: !cutFor(p), needs: 'Needs two clips' };
  return [
    ...EFFECTS.map((e): Entry => ({ id: `effect-${e.id}`, label: e.name, group: 'Effect', also: `filter ${e.category} ${wordsFor.effect(e.id)}`, icon: Sparkles, ...picture, run: () => { addEffect(e.id); } })),
    ...[...LOOKS, ...importedLooks(p)].map((l): Entry => ({ id: `look-${l.id}`, label: l.name, group: 'Look', also: `filter colour color grade lut ${l.category} ${wordsFor.look(l.id)}`, icon: Palette, ...picture, run: () => { applyLook(l.id); } })),
    { id: `look-${NO_LOOK}`, label: 'No look', group: 'Look', also: 'remove filter original colour color', icon: Palette, ...picture, run: () => { applyLook(NO_LOOK); } },
    ...TRANSITIONS.map((t): Entry => ({ id: `transition-${t.id}`, label: t.name, group: 'Transition', also: `${t.category} ${wordsFor.transition(t.id)}`, icon: Blend, ...cut, run: () => { addTransition(t.id); } })),
    ...TITLE_PRESETS.map((t): Entry => ({ id: `style-${t.id}`, label: t.name, group: 'Title style', also: `text ${t.category} ${wordsFor.titles(t.category)}`, icon: Type, run: () => { addTitle(t.id); } })),
    ...ownStyles.get().map((t): Entry => ({ id: `style-own-${t.id}`, label: t.name, group: 'Title style', also: 'text own saved', icon: Type, run: () => { addTitle(`own:${t.id}`); } })),
    ...SHAPE_CHOICES.map((s): Entry => ({ id: `shape-${s.id}`, label: s.name, group: 'Shape', also: `${s.category} ${s.words ?? ''}`, icon: Shapes, run: () => { addShape(s.id); } })),
    ...LAYERS.map((l): Entry => ({ id: `layer-${l.id}`, label: l.name, group: 'Layer', also: `${l.detail} ${l.words}`, icon: SquareDashed, run: () => { addLayer(l.id); } })),
    ...SFX.map((s): Entry => ({ id: `sfx-${s.id}`, label: s.name, group: 'Sound effect', also: `sfx ${s.category} ${wordsFor.sfx(s.id)}`, icon: AudioLines, run: () => { void addSfx(s.id); } })),
  ];
}
