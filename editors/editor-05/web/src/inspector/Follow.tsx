import { useContext, useState, type ReactNode } from 'react';
import { Crosshair, Ellipsis, EyeOff, Focus, SquareDashedMousePointer, Type } from 'lucide-react';
import type { Clip, EffectInstance, Follow, Mask, Project, Thing, Title } from '../../../shared/model/types.ts';
import { shotAt } from '../../../shared/render/plan.ts';
import { finderOf } from '../engine/finder.ts';
import { seek } from '../engine/index.ts';
import { tidy } from '../edit/model.ts';
import * as ties from '../edit/ties.ts';
import { keysOf } from '../state/commands.ts';
import { store, useEditor, type Marking } from '../state/editor.ts';
import { areaAlong, chosen, forget, goAlong, knownFor, markInClip, nameThing, release, releaseArea, releaseHold, startMarking } from '../state/following.ts';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { Button, IconButton, Param, Row, Section, Segmented } from '../ui/kit.tsx';
import { Num, Select, Selected, Toggle, useCursor, useFirst, usePatch } from './parts.tsx';
import { ShapeTiles } from './Picture.tsx';

/** Things that are followed through the picture, and everything that goes along with them. */

const quoted = (thing: Thing | undefined): string => `“${ties.nameOf(thing)}”`;

/** Tells when a thing is not known at the playhead, and leads to the place where it was seen last. */
function Lost({ thing, p, time }: { thing: Thing; p: Project; time: number }) {
  const finder = finderOf(p);
  const clip = finder.clipsOf(thing.mediaId).find((c) => c.start <= time + 1e-4 && c.end > time + 1e-4);
  if (!clip) return null;
  const { frame } = shotAt(clip, time);
  if (ties.covers(thing, frame)) return null;
  const [first, last] = ties.spanOf(thing);
  const at = ties.timeOf(finder, thing.mediaId, frame < first ? first : last, time);
  return <p className="hint">{quoted(thing)} is not known at the playhead. Everything stays where it was seen last. {at !== null && <button type="button" className="link" onClick={() => seek(at + 1e-4)}>Go there</button>}</p>;
}

/** Chooses between the things that are known here, or something new. */
function Which({ label, thing, known, m }: { label: string; thing: Thing; known: readonly Thing[]; m: Marking }) {
  const all = known.some((t) => t.id === thing.id) ? known : [thing, ...known];
  return <Select label={label} value={thing.id} options={[...all.map((t) => ({ id: t.id, label: ties.nameOf(t) })), { id: '', label: 'Something else…' }]} onChange={(id) => { const next = all.find((t) => t.id === id); if (next) chosen(m, next); else startMarking(m); }} />;
}

/** The first step: mark something, or take what is known already. */
function Start({ m, known, children }: { m: Marking; known: readonly Thing[]; children: ReactNode }) {
  return (
    <>
      <Button small onClick={() => startMarking(m)}>{children}</Button>
      {known.length > 0 && <div className="chips tight" role="group" aria-label="Known objects">{known.map((t) => <button key={t.id} type="button" className="chip" onClick={() => chosen(m, t)}>{ties.nameOf(t)}</button>)}</div>}
    </>
  );
}

function Ways({ follow, onChange }: { follow: Follow; onChange: (ways: ties.Ways) => void }) {
  return <><Toggle label="Grows with it" value={!!follow.grow} onChange={(grow) => onChange({ grow })} /><Toggle label="Turns with it" value={!!follow.turn} onChange={(turn) => onChange({ turn })} /></>;
}

const Ends = ({ thing, stop, label = 'Stop following' }: { thing: Thing; stop: () => void; label?: string }) => (
  <div className="pair">
    <Button small data-tip="Draw the box again at the playhead, for example where it was lost" onClick={() => startMarking({ kind: 'again', thing: thing.id })}>Mark again</Button>
    <Button small onClick={stop}>{label}</Button>
  </div>
);

/** For titles, shapes, areas, clips above others, and for zooms. */
export function FollowBox({ hint, camera }: { hint: string; camera?: boolean }) {
  const { entries } = useContext(Selected);
  const p = useEditor((s) => s.doc);
  const time = useCursor(!!p.things);
  const { follow } = useFirst<Title>();
  const thing = ties.thingIn(p, follow?.thing);
  const ids = entries.map((e) => e.id);
  const m: Marking = { kind: 'follow', items: ids };
  const known = knownFor(m, p, time).map((k) => k.thing);
  return (
    <Section title="Follow" id="follow">
      {follow && thing ? (
        <>
          <Which label="Goes with" thing={thing} known={known} m={m} />
          {camera ? (
            <>
              <Num prop="zoom:calm" keyed={false} label="Calm" tip="How much the camera leaves out small movements" base={0.5} scale={100} unit="%" />
              <Toggle label="Keeps its size" tip="The camera goes back when it comes closer" value={!!follow.grow} onChange={(grow) => goAlong(ids, { grow })} />
            </>
          ) : <Ways follow={follow} onChange={(ways) => goAlong(ids, ways)} />}
          <Lost thing={thing} p={p} time={time} />
          <Ends thing={thing} stop={() => release(ids)} />
        </>
      ) : <><p className="hint">{hint}</p><Start m={m} known={known}><Crosshair size={14} />Follow something…</Start></>}
    </Section>
  );
}

// ---- things in a clip ------------------------------------------------------------------------------

function ThingRow({ thing, clip, here }: { thing: Thing; clip: string; here: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const use = (m: Marking) => () => chosen(m, thing);
  return (
    <li>
      <Crosshair size={13} />
      <input aria-label="Name of the object" value={draft ?? ties.nameOf(thing)} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)}
        onBlur={() => { if (draft !== null && draft !== thing.name) nameThing(thing.id, draft); setDraft(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); setTimeout(() => (e.target as HTMLInputElement).blur(), 0); } }} />
      <IconButton small label={`What to do with ${ties.nameOf(thing)}`} onClick={(e) => openMenu(anchorOf(e.currentTarget), [
        { label: 'Hide it', icon: <EyeOff size={14} />, off: !here, run: use({ kind: 'hide', item: clip }) },
        { label: 'Let the camera follow it', icon: <Focus size={14} />, off: !here, run: use({ kind: 'hold', item: clip }) },
        { label: 'Add a title that goes with it', icon: <Type size={14} />, off: !here, run: use({ kind: 'title', item: null }) },
        '-',
        { label: 'Mark it again at the playhead', run: () => startMarking({ kind: 'again', thing: thing.id }) },
        { label: 'Remove', bad: true, run: () => forget(thing) },
      ], 'end')}><Ellipsis size={14} /></IconButton>
    </li>
  );
}

export function ObjectsBox() {
  const { entries } = useContext(Selected);
  const c = useFirst<Clip>();
  const p = useEditor((s) => s.doc);
  const list = ties.thingsOf(p, c.mediaId);
  const time = useCursor(list.length > 0);
  const finder = finderOf(p);
  const clip = finder.clip(c.id);
  const inside = !!clip && time >= clip.start - 1e-4 && time < clip.end - 1e-4;
  const frame = clip && inside ? shotAt(clip, time).frame : -1;
  return (
    <Section title="Objects" id="objects">
      <p className="hint">Draw a box around a face, a car or a sign. It is found again in all pictures of the shot.</p>
      <Button small wide data-tip={entries.length > 1 ? 'Changes all selected clips of the same shot' : undefined} data-keys={keysOf('hide')} onClick={() => markInClip('hide')}><EyeOff size={14} />Hide something…</Button>
      <Button small wide data-keys={keysOf('hold')} data-tip="Moves the part that is shown, so that a person stays in the middle" onClick={() => markInClip('hold')}><Focus size={14} />Let the camera follow something…</Button>
      <Button small wide onClick={() => startMarking({ kind: 'title', item: c.id })}><Type size={14} />Title that goes with something…</Button>
      {list.length > 0 && <ul className="things">{list.map((t) => <ThingRow key={t.id} thing={t} clip={c.id} here={inside && ties.covers(t, frame)} />)}</ul>}
    </Section>
  );
}

/** The part of the picture that is shown moves with something. */
export function CameraBox() {
  const { entries } = useContext(Selected);
  const c = useFirst<Clip>();
  const patch = usePatch<Clip>();
  const p = useEditor((s) => s.doc);
  const time = useCursor(!!c.hold);
  const thing = ties.thingIn(p, c.hold?.thing);
  if (!c.hold || !thing) return null;
  const m: Marking = { kind: 'hold', item: c.id };
  return (
    <Section title="Camera follows" id="hold">
      <Which label="Object" thing={thing} known={knownFor(m, p, time).map((k) => k.thing)} m={m} />
      <Param label="Closer" value={ties.closeness(c)} base={1.35} min={1} max={8} log scale={100} unit="%" onChange={(k) => patch('Go closer', 'closeness', (x) => (x.hold ? ties.withCloseness(x, k) : x))} />
      <Num prop="hold:x" keyed={false} label="Sideways" base={0.5} zero={0.5} min={-0.5} max={0.5} scale={100} unit="%" />
      <Num prop="hold:y" keyed={false} label="Up, down" base={0.5} zero={0.5} min={-0.5} max={0.5} scale={100} unit="%" />
      <Num prop="hold:calm" keyed={false} label="Calm" base={0.5} scale={100} unit="%" />
      <Lost thing={thing} p={p} time={time} />
      <Ends thing={thing} label="Stop moving" stop={() => releaseHold(entries.map((e) => e.id))} />
    </Section>
  );
}

// ---- where an effect works -------------------------------------------------------------------------------

export function AreaOf({ f, set }: { f: EffectInstance; set: (label: string, key: string, change: (f: EffectInstance) => EffectInstance) => void }) {
  const { entries } = useContext(Selected);
  const p = useEditor((s) => s.doc);
  const shown = useEditor((s) => s.handles === `area:${f.id}`);
  const time = useCursor(!!f.area && !!p.things);
  const { area, follow } = f;
  const [{ id }] = entries;
  const thing = ties.thingIn(p, follow?.thing);
  const m: Marking = { kind: 'area', item: id, effect: f.id };
  const handles = (on: boolean) => store.set({ handles: on ? `area:${f.id}` : 'box' });
  const change = (label: string, key: string, patch: Partial<Mask>) => set(label, `${f.id}:area:${key}`, (x) => (x.area ? { ...x, area: tidy({ ...x.area, ...patch }) } : x));
  const known = area ? knownFor(m, p, time).map((k) => k.thing) : [];
  return (
    <>
      <Row label="Where">
        <Segmented label="Where the effect works" value={area ? 'area' : 'all'} options={[{ id: 'all', label: 'Everywhere' }, { id: 'area', label: 'In an area' }]} onChange={(where) => {
          if (where === 'all') { handles(false); set('Remove area', `${f.id}:area`, ({ area: _area, follow: _follow, ...rest }) => rest); }
          else if (!area) { set('Add area', `${f.id}:area`, (x) => ({ ...x, area: { shape: 'ellipse', x: 0.5, y: 0.5, w: 0.5, h: 0.5, feather: 0.05 } })); if (entries.length === 1) handles(true); }
        }} />
      </Row>
      {area && (
        <>
          <ShapeTiles label="Shape of the area" value={area.shape} onChange={(shape) => { change('Change area', 'shape', { shape }); if (entries.length === 1) handles(true); }} />
          <Param label="Soft edge" value={area.feather ?? 0} base={0} max={0.5} scale={100} unit="%" onChange={(feather) => change('Change area', 'feather', { feather })} />
          <Toggle label="Inside out" value={!!area.invert} onChange={(on) => change('Change area', 'invert', { invert: on || undefined })} />
          {entries.length === 1 && <Button small className={shown ? 'on' : ''} aria-pressed={shown} onClick={() => handles(!shown)}><SquareDashedMousePointer size={14} />{shown ? 'Hide the handles' : 'Change it in the picture'}</Button>}
          {follow && thing ? (
            <>
              <Which label="Goes with" thing={thing} known={known} m={m} />
              <Ways follow={follow} onChange={(ways) => areaAlong(id, f.id, thing.id, ways)} />
              <Lost thing={thing} p={p} time={time} />
              <Ends thing={thing} stop={() => releaseArea(id, f.id)} />
            </>
          ) : entries.length === 1 && <Start m={m} known={known}><Crosshair size={14} />Follow something…</Start>}
        </>
      )}
    </>
  );
}
