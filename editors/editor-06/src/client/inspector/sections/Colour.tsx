// Everything about colour: looks, light, tone wheels, imported tables, and comparing with the original.
import { Copy, Eye, FileUp, Pipette, Trash2, WandSparkles } from 'lucide-react';
import { useMemo, useRef, type KeyboardEvent } from 'react';
import { encodeTable, LOOKS, parseCube } from '@shared/render';
import type { AnyItem, Clip, ColorAdjust, Look, Project } from '@shared/types';
import { findItem, newId, setProject, setProps, type ItemPatch } from '../../edit/ops';
import { decodeText } from '../../edit/srt';
import { begin, cancel, commit, notify, update, useEditor } from '../../state/store';
import { Button, IconButton, Row, Select } from '../../ui';
import { autoColor } from '../model/auto-color';
import { useOnlyItem } from '../model/only';
import { field, MIXED, steady, useLens, useScope, useShared, type Lens } from '../model/shared';
import { withColor } from '../model/shots';
import { neutralise } from '../model/white-balance';
import { LiveTiles, type Choice } from '../parts/LiveTiles';
import { Part } from '../parts/Part';
import { Actions, Note, NumberRow } from '../parts/rows';
import { tileProject } from '../stills/draw';
import { useCalmProject, useItemPicture } from '../stills/hooks';
import { pictureOf } from '../stills/pictures';
import { MatchShot } from './MatchShot';
import { Wheel, type Rgb } from './Wheel';
import wheelCss from './Wheel.module.css';

const COLOR_KEYS = ['color', 'look', 'lut'] as const;
const colorOf = (item: AnyItem): ItemPatch => ({ color: (item as Clip).color, look: (item as Clip).look, lut: (item as Clip).lut });
const NO_COLOR: ItemPatch = { color: undefined, look: undefined, lut: undefined };

// ---------------------------------------------------------------- compare and copy

export function ColourBar() {
  const { ids } = useScope(), only = useOnlyItem();
  const changed = useEditor((s) => ids.some((id) => { const p = steady(s), it = p && findItem(p, id)?.item; return !!it && COLOR_KEYS.some((k) => (it as Clip)[k] !== undefined); }));
  const others = useEditor((s) => (s.project?.clips.length ?? 0) > (ids.length === 1 && s.project?.clips.some((c) => c.id === ids[0]) ? 1 : 0));
  // Shown like a drag that is always taken back, so nothing is saved and no undo step is left behind.
  const showBefore = () => { begin('Compare', { temporary: true }); update((p) => setProps(p, ids, NO_COLOR, { kinds: ['clip', 'overlay'] })); };
  const stop = () => { if (useEditor.getState().gesture?.temporary) cancel(); };
  const key = (e: KeyboardEvent, down: boolean) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault(); e.stopPropagation();
    if (!down) stop(); else if (!e.repeat) showBefore();
  };
  const copy = () => {
    const from = only!.item;
    commit('Copy colour to all clips', (p) => setProps(p, p.clips.map((c) => c.id), colorOf(from)));
    notify({ kind: 'info', key: 'colour', text: 'All clips now have the same colours.' });
  };
  return (
    <Actions top>
      <Button
        size="s" icon={Eye} disabled={!changed} title="Hold to see the picture without colour changes"
        onPointerDown={(e) => { if (e.button === 0) { e.currentTarget.setPointerCapture(e.pointerId); showBefore(); } }}
        onPointerUp={stop} onPointerCancel={stop} onKeyDown={(e) => key(e, true)} onKeyUp={(e) => key(e, false)} onBlur={stop}
      >Hold to compare</Button>
      {only && <Button size="s" icon={Copy} disabled={!others} onClick={copy}>Copy to all clips</Button>}
      <MatchShot />
    </Actions>
  );
}

// ---------------------------------------------------------------- looks

const LOOK: Lens<Look | undefined> = { initial: undefined, get: (it) => (it as Clip).look, set: (_, look) => ({ look }) };
const STRENGTH: Lens<number> = { initial: 1, get: (it) => (it as Clip).look?.amount ?? 1, set: (it, amount) => { const { look } = it as Clip; return look ? { look: { ...look, amount } } : {}; } };
const LOOK_LENSES = [LOOK];

export function LooksPart() {
  const { ids, style } = useScope(), id = useShared((it) => (it as Clip).look?.id ?? ''), amount = useShared(STRENGTH.get);
  const calm = useCalmProject(), item = calm ? findItem(calm, ids.at(-1) ?? '')?.item : undefined, picture = useItemPicture(calm, item);
  const color = (item as Clip | undefined)?.color, lut = (item as Clip | undefined)?.lut, luts = calm?.luts;
  const strength = amount === MIXED ? 1 : amount;
  const choices = useMemo<Choice[]>(() => LOOKS.map((l) => ({
    ...l,
    scene: calm && picture ? { frame: 0, project: tileProject(calm, { id: 'tile', mediaId: picture, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'cover', color, lut, look: { id: l.id, amount: strength } } as Clip, picture, 1) } : null,
    // Only what is listed changes the pictures; the rest of the project does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [picture, color, lut, luts, strength]);
  const pick = (next: string) => {
    commit(next ? `Apply look ${LOOKS.find((l) => l.id === next)!.name}` : 'Remove look', (p) => setProps(p, style, (it) => ({ look: next ? { id: next, amount: (it as Clip).look?.amount ?? 1 } : undefined })));
  };
  return (
    <Part id="look" title="Look" lenses={LOOK_LENSES}>
      {id !== '' && <NumberRow lens={STRENGTH} label="Strength" what="look strength" min={0} max={1} step={0.01} scale={100} unit="%" />}
      <LiveTiles id="looks" label="Looks" many="looks" none="No look" choices={choices} value={id === MIXED ? null : id} onPick={pick} />
    </Part>
  );
}

// ---------------------------------------------------------------- sliders

type Slot = Exclude<keyof ColorAdjust, 'lift' | 'gamma' | 'gain' | 'curves'>;
interface Adjustment { key: Slot; label: string; min?: number; max?: number; unit?: string }
const LIGHT: Adjustment[] = [
  { key: 'exposure', label: 'Exposure' }, { key: 'contrast', label: 'Contrast' }, { key: 'highlights', label: 'Highlights' }, { key: 'shadows', label: 'Shadows' }, { key: 'whites', label: 'Whites' }, { key: 'blacks', label: 'Blacks' },
];
const TONE: Adjustment[] = [
  { key: 'temperature', label: 'Warmth' }, { key: 'tint', label: 'Tint' }, { key: 'saturation', label: 'Saturation' }, { key: 'vibrance', label: 'Vibrance' }, { key: 'hue', label: 'Hue', min: -180, max: 180, unit: '°' }, { key: 'fade', label: 'Fade', min: 0 },
];
const lensOf = new Map([...LIGHT, ...TONE].map((a) => [a.key, field('color', a.key, 0)]));
const LIGHT_LENSES = LIGHT.map((a) => lensOf.get(a.key)!), TONE_LENSES = TONE.map((a) => lensOf.get(a.key)!);
const rows = (list: Adjustment[]) => list.map((a) => <NumberRow key={a.key} lens={lensOf.get(a.key)!} label={a.label} min={a.min ?? -100} max={a.max ?? 100} step={1} origin={0} unit={a.unit} signed={a.min !== 0} />);

const mergeColor = (item: AnyItem, patch: ColorAdjust): ItemPatch => ({ color: withColor((item as Clip).color, patch) });

export function LightPart() {
  const { style } = useScope(), project = useEditor((s) => s.project), only = useOnlyItem(), picture = useItemPicture(project, only?.item);
  const auto = () => {
    const p = picture && pictureOf(picture);
    if (p) commit('Adjust colour automatically', (q) => setProps(q, style, (item) => mergeColor(item, autoColor(p))));
  };
  return (
    <Part id="light" title="Light" lenses={LIGHT_LENSES} action={only && <Button size="s" variant="quiet" icon={WandSparkles} disabled={!picture} title="Sets light, contrast and warmth from the picture" onClick={auto}>Auto</Button>}>
      {rows(LIGHT)}
    </Part>
  );
}

export function TonePart() {
  const { style } = useScope();
  const pick = () => window.dispatchEvent(new CustomEvent('rushes:pick-colour', {
    detail: { label: 'Click something that should be white or grey', onPick: (hex: string) => { commit('Set white balance', (p) => setProps(p, style, (item) => mergeColor(item, neutralise(hex, (item as Clip).color)))); } },
  }));
  return (
    <Part id="tone" title="Colour" lenses={TONE_LENSES} action={<IconButton icon={Pipette} size="s" label="White balance" detail="Then click something white or grey in the picture" onClick={pick} />}>
      {rows(TONE)}
    </Part>
  );
}

// ---------------------------------------------------------------- wheels

const ZERO: Rgb = [0, 0, 0];
const WHEELS = [{ key: 'lift', label: 'Shadows' }, { key: 'gamma', label: 'Midtones' }, { key: 'gain', label: 'Highlights' }].map((w) => ({ ...w, lens: field<Rgb>('color', w.key, ZERO) }));
const WHEEL_LENSES = WHEELS.map((w) => w.lens);

export function WheelsPart() {
  return (
    <Part id="wheels" title="Colour wheels" defaultOpen={false} lenses={WHEEL_LENSES} hint="Drag the point towards a colour to tint only the dark, middle or bright parts. Hold Shift to go slower, double-click to go back.">
      <div className={wheelCss.wheels}>{WHEELS.map((w) => <BoundWheel key={w.key} label={w.label} lens={w.lens} />)}</div>
    </Part>
  );
}
function BoundWheel({ label, lens }: { label: string; lens: Lens<Rgb> }) {
  const { value, onStart, onChange, onEnd, onCancel } = useLens(lens, `colour of ${label.toLowerCase()}`);
  return <Wheel label={label} value={value} onStart={onStart} onChange={onChange} onEnd={onEnd} onCancel={onCancel} />;
}

// ---------------------------------------------------------------- .cube tables

const TABLE: Lens<Clip['lut'] | undefined> = { initial: undefined, get: (it) => (it as Clip).lut, set: (_, lut) => ({ lut }) };
const TABLE_AMOUNT: Lens<number> = { initial: 1, get: (it) => (it as Clip).lut?.amount ?? 1, set: (it, amount) => { const { lut } = it as Clip; return lut ? { lut: { ...lut, amount } } : {}; } };
const TABLE_LENSES = [TABLE];
const MOST_BYTES = 40_000_000;

/** Takes a table out of the project and off every item that uses it. */
const removeTable = (p: Project, id: string): Project => {
  const { [id]: _, ...rest } = p.luts ?? {};
  const users = [...p.clips, ...(p.overlays ?? [])].filter((i) => i.lut?.id === id).map((i) => i.id);
  return setProject(setProps(p, users, { lut: undefined }), { luts: Object.keys(rest).length ? rest : undefined });
};

export function TablePart() {
  const { style } = useScope(), input = useRef<HTMLInputElement>(null), used = useShared((it) => (it as Clip).lut?.id ?? '');
  const luts = useEditor((s) => s.project?.luts), list = Object.entries(luts ?? {});
  const open = async (file: File) => {
    try {
      if (file.size > MOST_BYTES) throw new Error('This file is too large for a colour table.');
      const table = parseCube(decodeText(new Uint8Array(await file.arrayBuffer()))), id = newId(), name = file.name.replace(/\.cube$/i, '') || table.title || 'Table';
      commit('Import colour table', (p) => setProps(setProject(p, { luts: { ...p.luts, [id]: { name, ...encodeTable(table) } } }), style, { lut: { id, amount: 1 } }));
    } catch (e) { notify({ kind: 'error', key: 'cube', text: `${file.name} was not imported. ${(e as Error).message}` }); }
  };
  return (
    <Part id="table" title="Colour table" defaultOpen={false} lenses={TABLE_LENSES} hint="Tables from camera makers and colourists, as .cube files (LUTs). They come before all other colour settings.">
      {list.length > 0 && (
        <Row label="Table">
          <Select width="100%" value={used === MIXED ? null : used || 'none'} options={[{ value: 'none', label: 'None' }, ...list.map(([id, l]) => ({ value: id, label: l.name }))]} onChange={(id) => { commit('Change colour table', (p) => setProps(p, style, { lut: id === 'none' ? undefined : { id, amount: 1 } })); }} />
          {used !== MIXED && used && <IconButton icon={Trash2} size="s" variant="danger" label="Remove this table from the project" onClick={() => { commit('Remove colour table', (p) => removeTable(p, used)); }} />}
        </Row>
      )}
      {used !== '' && <NumberRow lens={TABLE_AMOUNT} label="Strength" what="table strength" min={0} max={1} step={0.01} scale={100} unit="%" />}
      <Actions><Button size="s" icon={FileUp} onClick={() => input.current?.click()}>Import .cube file</Button></Actions>
      {!list.length && <Note>Imported tables stay in this project and can be used on any clip.</Note>}
      <input ref={input} type="file" accept=".cube,text/plain" hidden onChange={(e) => { const [file] = e.target.files ?? []; e.target.value = ''; if (file) void open(file); }} />
    </Part>
  );
}
