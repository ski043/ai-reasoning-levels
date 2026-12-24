import { WrapText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DEFAULT_FONT, loadFonts, TITLE_PRESETS } from '@shared/render';
import type { Project, Title } from '@shared/types';
import * as ops from '../../edit/ops';
import { shapeFor, type CaptionShape } from '../../speech/compose';
import { begin, cancel, commit, end, getProject, notify, update } from '../../state/store';
import { Button, Row, Segmented, SliderField } from '../../ui';
import { restyleTitles } from '../add';
import { CatalogueTile } from '../common/CatalogueTile';
import { Shelves } from '../common/Shelves';
import { findTitleStyle, ownStyles } from '../catalogue/title-styles';
import { titleScene } from '../live/scenes';
import { fitCaptions, lineRoom, placeOf, PLACES, putCaptions, shapeOf } from './fit';
import { captionsFitted, selectedIds, setShape } from './state';
import css from './CaptionStyles.module.css';

const SCENES = new Map(TITLE_PRESETS.map((p) => [p.id, titleScene(p.id, p)]));
const FITTING = [...TITLE_PRESETS.filter((p) => p.category === 'Captions'), ...TITLE_PRESETS.filter((p) => p.category === 'Basics' || p.category === 'Social')];

/** Style, place and line length of all captions together. */
export function CaptionStyles({ project: p, captions }: { project: Project; captions: readonly Title[] }) {
  const first = captions[0], own = ownStyles.use(), [wish, setWish] = useState<CaptionShape | null>(null);
  const made = useMemo(() => shapeOf(captions), [captions]), lines = wish ?? made, room = useMemo(() => lineRoom(p, first, captions.map((c) => c.text)), [p, first, captions]);
  const gesture = (label: string, patch: (v: number) => Partial<Title>) => ({ onStart: () => begin(label), onChange: (v: number) => update((now) => captionsFitted(ops.styleCaptions(now, patch(v)), now)), onEnd: end, onCancel: cancel });
  const breakAgain = () => {
    if (!commit('Break caption lines', (now) => fitCaptions(now, now, { wish: lines, keep: selectedIds() }), { select: [] })) { notify({ kind: 'info', key: 'caption-lines', text: 'The captions have these lines already.' }); return; }
    setShape(p, lines);
    setWish(null);
  };
  const apply = useMemo(() => (id: string) => {
    const preset = findTitleStyle(id);
    // Its letters decide where lines break, so they have to be there first.
    if (preset) void loadFonts([preset.style.font ?? DEFAULT_FONT]).catch(() => {}).then(() => { const now = getProject(); if (now) restyleTitles(ops.captionsOf(now).map((c) => c.id), preset); });
  }, []);
  const tile = (id: string, name: string, scene: ReturnType<typeof titleScene>) => <CatalogueTile key={id} shelf="title" id={id} name={name} scene={scene} drag={{ type: 'title', preset: id }} verb="Use for all captions" onUse={apply} />;
  return (
    <Shelves
      id="caption-styles" minWidth={118} query="" noun="style" onClearQuery={() => {}}
      sections={[
        { title: 'Styles for all captions', content: FITTING.filter((p) => p.category === 'Captions').map((p) => tile(p.id, p.name, SCENES.get(p.id)!)) },
        { title: 'My styles', content: own.map((s) => tile(`own:${s.id}`, s.name, titleScene(`own:${s.id}`, s))) },
        { title: 'More styles', content: FITTING.filter((p) => p.category !== 'Captions').map((p) => tile(p.id, p.name, SCENES.get(p.id)!)) },
      ]}
    >
      <div className={css.settings}>
        <Row label="Place"><Segmented wide label="Place in the picture" value={placeOf(p, captions)} onChange={(v) => { commit('Move captions', (now) => putCaptions(now, v)); }} options={PLACES} /></Row>
        <SliderField label="Size" min={0.02} max={0.16} step={0.001} scale={p.height} precision={0} unit="px" value={first.size} defaultValue={ops.defaultCaptionStyle(p).size} {...gesture('Change caption size', (size) => ({ size }))} />
        <SliderField label="Line length" min={8} max={Math.min(60, Math.max(12, room))} step={1} value={Math.min(lines.maxChars, room)} defaultValue={Math.min(shapeFor(p).maxChars, room)} onChange={(maxChars) => setWish({ ...lines, maxChars })} hint={room < 60 ? `Most characters in a line. At this size ${room} have room.` : 'Most characters in a line.'} />
        <Row label="Lines"><Segmented wide label="Lines per caption" value={String(lines.maxLines)} onChange={(v) => setWish({ ...lines, maxLines: Number(v) })} options={[{ value: '1', label: 'One' }, { value: '2', label: 'Two' }]} /></Row>
        <div className={css.wrap}><Button wide icon={WrapText} onClick={breakAgain}>Break lines again</Button></div>
      </div>
    </Shelves>
  );
}
