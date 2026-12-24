import { useEffect, useMemo, useState } from 'react';
import { Copy, Ellipsis, Group as GroupIcon, Lock, Trash2 } from 'lucide-react';
import type { Clip } from '../../../shared/model/types.ts';
import { entryOf, isLocked, isMediaList, trackName, type Entry, type ListName } from '../edit/model.ts';
import { zoomIn } from '../edit/zoom.ts';
import { rename, setTrack } from '../state/actions.ts';
import { keysOf, run } from '../state/commands.ts';
import { heardIn, mediaOf, useEditor, useEditorShallow } from '../state/editor.ts';
import { selectedEntries } from '../state/live.ts';
import { label as labelOf } from '../timeline/ClipView.tsx';
import { hueOf } from '../timeline/gestures.ts';
import { clipMenu } from '../timeline/Timeline.tsx';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { Button, IconButton } from '../ui/kit.tsx';
import { CamerasBox } from './Cameras.tsx';
import { ColourTab } from './Colour.tsx';
import { CameraBox, FollowBox, ObjectsBox } from './Follow.tsx';
import { KeyList, MotionTab } from './Motion.tsx';
import { Num, Selected } from './parts.tsx';
import { Beside, Blend, CropBox, Cutout, Edges, Fades, MaskBox, Place, Stabilise } from './Picture.tsx';
import { ProjectBox } from './Project.tsx';
import { SoundTab } from './Sound.tsx';
import { SpeedTab } from './Speed.tsx';
import { CaptionLook, CueText, ShapeStyle, Timing, TransitionBox } from './Things.tsx';
import { TitleStyle, TitleText } from './Words.tsx';
import { ZoomTab } from './Zoom.tsx';

/** Settings of what is selected, or of the whole project. */

type Tab = 'picture' | 'colour' | 'sound' | 'speed' | 'motion' | 'text' | 'shape' | 'zoom';
const NAMES: Record<Tab, string> = { picture: 'Picture', colour: 'Colour', sound: 'Sound', speed: 'Speed', motion: 'Motion', text: 'Text', shape: 'Shape', zoom: 'Zoom' };
type Kind = 'clip' | 'sound' | 'title' | 'shape' | 'adjust' | 'zoom' | 'cue' | 'mixed';
const KIND: Record<ListName, Kind> = { clips: 'clip', overlays: 'clip', audio: 'sound', titles: 'title', shapes: 'shape', adjustments: 'adjust', cues: 'cue' };
const kindOf = (e: Entry): Kind => (zoomIn(e) ? 'zoom' : KIND[e.list]);

/** The tab stays the same while clicking from clip to clip. */
const last = new Map<Kind, Tab>();

function tabsFor(kind: Kind, entries: readonly Entry[]): Tab[] {
  switch (kind) {
    case 'clip': {
      const media = entries.map((e) => mediaOf((e.item as Clip).mediaId));
      const moving = media.every((m) => m?.type === 'video');
      const heard = entries.some((e) => heardIn(e.item)?.hasAudio);
      return ['picture', 'colour', ...(heard ? ['sound' as const] : []), ...(moving ? ['speed' as const] : []), 'motion'];
    }
    case 'sound': return ['sound', 'speed'];
    case 'title': return ['text', 'picture', 'motion'];
    case 'shape': return ['shape', 'motion'];
    case 'adjust': return ['colour', 'picture'];
    case 'zoom': return ['zoom', 'colour'];
    default: return [];
  }
}

export function Inspector() {
  const s = useEditorShallow((x) => ({ doc: x.doc, selection: x.selection, cut: x.cut, media: x.media }));
  const entries = useMemo(() => selectedEntries(undefined, s.doc, s.selection), [s.doc, s.selection]);
  const cut = s.cut ? entryOf(s.doc, s.cut) : undefined;
  if (cut && (cut.item as Clip).transition) {
    return (
      <>
        <div className="head"><i className="kind" style={{ '--hue': 'var(--text)' } as React.CSSProperties} /><strong className="grow">Transition</strong></div>
        <div className="scroll"><TransitionBox id={cut.id} /></div>
      </>
    );
  }
  if (entries.length === 0) {
    return (
      <>
        <div className="head"><i className="kind" style={{ '--hue': 'var(--accent)' } as React.CSSProperties} /><strong className="grow cutoff">Project</strong></div>
        <div className="scroll"><ProjectBox /></div>
      </>
    );
  }
  return <Selection key={entries.length === 1 ? entries[0].id : 'many'} entries={entries} />;
}

function Selection({ entries }: { entries: Entry[] }) {
  const kinds = new Set(entries.map(kindOf));
  const kind: Kind = kinds.size === 1 ? [...kinds][0] : 'mixed';
  const lists = useMemo(() => [...new Set(entries.map((e) => e.list))], [entries]);
  const tabs = tabsFor(kind, entries);
  const wanted = last.get(kind);
  const [chosen, setChosen] = useState<Tab | null>(null);
  const tab = chosen && tabs.includes(chosen) ? chosen : wanted && tabs.includes(wanted) ? wanted : tabs[0];
  const show = (next: Tab) => { last.set(kind, next); setChosen(next); };
  useEffect(() => {
    const listen = (e: Event) => { const next = (e as CustomEvent<Tab>).detail; if (tabs.includes(next)) show(next); };
    window.addEventListener('kerf:tab', listen);
    return () => window.removeEventListener('kerf:tab', listen);
  });
  const e = entries[0];
  const one = entries.length === 1;
  const media = isMediaList(e.list) ? mediaOf((e.item as Clip).mediaId) : undefined;
  const locked = useEditor((x) => entries.find((o) => isLocked(x.doc, o.row))?.row);
  const moving = kind === 'clip' && entries.every((x) => mediaOf((x.item as Clip).mediaId)?.type === 'video');
  return (
    <Selected.Provider value={useMemo(() => ({ lists, entries }), [lists, entries])}>
      <div className="head">
        <i className="kind" style={{ '--hue': kind === 'mixed' ? 'var(--text-2)' : hueOf(e.list, media) } as React.CSSProperties} />
        {one && e.list !== 'cues' && e.list !== 'titles' ? <NameField entry={e} /> : <strong className="grow cutoff">{one ? labelOf(e, media) : `${entries.length} items`}</strong>}
        {locked && <IconButton small on label={`The track “${trackName(locked)}” is locked. Click to unlock it.`} onClick={() => setTrack(locked, 'Unlock', { locked: undefined })}><Lock size={14} /></IconButton>}
        {one && <IconButton small label="More" onClick={(x) => openMenu(anchorOf(x.currentTarget), clipMenu(e), 'end')}><Ellipsis size={15} /></IconButton>}
      </div>
      {tabs.length > 1 && <div className="tabs"><div className="seg" role="tablist">{tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => show(t)}>{NAMES[t]}</button>)}</div></div>}
      <div className="scroll" key={tab ?? kind}>
        {kind === 'clip' && tab === 'picture' && <><CamerasBox /><Place /><Fades hint={lists.includes('clips') ? 'From and to black, together with the sound.' : undefined} />{moving && <Stabilise />}<CameraBox /><ObjectsBox />{lists.length === 1 && lists[0] === 'overlays' && <FollowBox hint="The clip goes along with something in the picture below it." />}<CropBox /><Edges /><MaskBox field="mask" title="Mask" hint="Shows only a part of the picture." /><Cutout />{lists.includes('clips') && lists.length === 1 && <Beside />}{one && <Timing entry={e} />}</>}
        {(kind === 'clip' || kind === 'adjust' || kind === 'zoom') && tab === 'colour' && <ColourTab />}
        {tab === 'zoom' && <ZoomTab />}
        {kind === 'clip' && tab === 'sound' && <SoundTab own />}
        {kind === 'sound' && tab === 'sound' && <><SoundTab own={false} /><Fades />{one && <Timing entry={e} />}{one && <KeyList />}</>}
        {tab === 'speed' && <SpeedTab />}
        {tab === 'motion' && <MotionTab text={kind === 'title'} />}
        {kind === 'title' && tab === 'text' && <>{one && <TitleText />}<TitleStyle /></>}
        {kind === 'title' && tab === 'picture' && <><Place /><FollowBox hint="The title goes along with something in the picture, for example a face or a car." /><Fades /><BlendBox />{one && <Timing entry={e} />}</>}
        {kind === 'shape' && tab === 'shape' && <><ShapeStyle /><Place /><FollowBox hint="The shape goes along with something in the picture, for example an arrow that points at a ball." /><Fades /><BlendBox />{one && <Timing entry={e} />}</>}
        {kind === 'adjust' && tab === 'picture' && <><AdjustBox /><MaskBox field="region" title="Area" hint="Limits the change to a part of the picture." /><FollowBox hint="The area goes along with something in the picture, for example to make a face brighter." /><Fades />{one && <Timing entry={e} />}</>}
        {kind === 'cue' && <>{one && <CueText entry={e} />}<CaptionLook /></>}
        {kind === 'mixed' && <Mixed entries={entries} />}
      </div>
    </Selected.Provider>
  );
}

function NameField({ entry }: { entry: Entry }) {
  const media = isMediaList(entry.list) ? mediaOf((entry.item as Clip).mediaId) : undefined;
  const shown = labelOf(entry, media);
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input aria-label="Name of the clip" value={draft ?? shown} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)}
      onBlur={() => { if (draft !== null && draft !== shown) rename(entry.id, draft === media?.name ? '' : draft); setDraft(null); }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setDraft(null); setTimeout(() => (e.target as HTMLInputElement).blur(), 0); } }} />
  );
}

const BlendBox = () => <section className="section open"><div className="inside top"><Blend /></div></section>;
const AdjustBox = () => <section className="section open"><div className="inside top"><Num prop="opacity" label="Strength" base={1} scale={100} unit="%" /></div></section>;

function Mixed({ entries }: { entries: readonly Entry[] }) {
  const grouped = useEditor((s) => { const names = new Set([...s.selection].map((id) => (entryOf(s.doc, id)?.item as Clip | undefined)?.group)); return names.size === 1 && !names.has(undefined); });
  const placed = entries.filter((e) => ['clips', 'overlays', 'titles', 'shapes'].includes(e.list));
  const heard = entries.filter((e) => heardIn(e.item)?.hasAudio);
  const context = (list: Entry[]) => ({ lists: [...new Set(list.map((e) => e.list))], entries: list });
  return (
    <>
      <div className="actions">
        <Button small onClick={() => run(grouped ? 'ungroup' : 'group')} data-keys={keysOf(grouped ? 'ungroup' : 'group')} data-tip={grouped ? 'Move them on their own again' : 'Always select and move them together'}><GroupIcon size={14} />{grouped ? 'Ungroup' : 'Group'}</Button>
        <Button small onClick={() => run('duplicate')}><Copy size={14} />Duplicate</Button>
        <Button small kind="danger" onClick={() => run('delete')}><Trash2 size={14} />Delete</Button>
      </div>
      {placed.length > 0 && <Selected.Provider value={context(placed)}><Place /></Selected.Provider>}
      {heard.length > 0 && <Selected.Provider value={context(heard)}><section className="section open"><div className="inside top"><Num prop="volume" label="Volume" base={1} max={2} scale={100} unit="%" /></div></section></Selected.Provider>}
    </>
  );
}
