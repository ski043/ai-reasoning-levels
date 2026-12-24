import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Marker } from '../../../shared/model/types.ts';
import { exactFps, formatTimecode } from '../../../shared/timeline/time.ts';
import { FIXED, soundsAt } from '../edit/marks.ts';
import { FormatControls } from '../inspector/Project.tsx';
import { Toggle } from '../inspector/parts.tsx';
import { closeDialog, edit, mediaOf, store, useEditor, useEditorShallow, type Dialog } from '../state/editor.ts';
import { MARKER_COLORS } from '../timeline/Ruler.tsx';
import { anchorOf, Popover, type Anchor } from '../ui/float.tsx';
import { Button, IconButton, Row, Segmented, Sheet } from '../ui/kit.tsx';
import { CaptureSheet } from './Capture.tsx';
import { CommandSheet, ShortcutSheet } from './Commands.tsx';
import { ExportSheet } from './Export.tsx';
import { ConflictSheet, HistorySheet, ProjectsSheet } from './Projects.tsx';
import { ReplaceSheet } from './Replace.tsx';
import { SilenceSheet } from './Silence.tsx';
import { TranscribeSheet } from './Transcribe.tsx';
import { VoiceRecorder } from './Voice.tsx';

/** The window that is open right now. There is never more than one. */

export function Dialogs() {
  const dialog = useEditor((s) => s.dialog);
  return <>{dialog && <Open dialog={dialog} />}<MarkerEditor /></>;
}

function Open({ dialog: d }: { dialog: Dialog }) {
  switch (d.kind) {
    case 'export': return <ExportSheet />;
    case 'projects': return <ProjectsSheet />;
    case 'history': return <HistorySheet />;
    case 'shortcuts': return <ShortcutSheet />;
    case 'commands': return <CommandSheet />;
    case 'settings': return <SettingsSheet />;
    case 'conflict': return <ConflictSheet theirs={d.theirs} />;
    case 'silence': return <SilenceSheet id={d.id} />;
    case 'replace': return <ReplaceSheet items={d.items} />;
    case 'record': return d.what === 'voice' ? <VoiceRecorder /> : <CaptureSheet key={d.what} what={d.what} />;
    case 'transcribe': return <TranscribeSheet />;
    case 'name': return <NameSheet {...d} />;
    case 'confirm': return (
      <Sheet title={d.title} width={440} onClose={closeDialog} footer={<><span className="grow" /><Button onClick={closeDialog}>Cancel</Button><Button autoFocus kind={d.danger ? 'danger' : 'main'} onClick={() => { closeDialog(); d.run(); }}>{d.action}</Button></>}>
        <p className="quiet lead">{d.text}</p>
      </Sheet>
    );
  }
}

function NameSheet({ title, text, value, action, run }: Extract<Dialog, { kind: 'name' }>) {
  const [name, setName] = useState(value);
  const done = () => { if (!name.trim()) return; closeDialog(); run(name.trim()); };
  return (
    <Sheet title={title} width={440} onClose={closeDialog} footer={<><span className="grow" /><Button onClick={closeDialog}>Cancel</Button><Button kind="main" disabled={!name.trim()} onClick={done}>{action}</Button></>}>
      <div className="naming">
        <input className="field" autoFocus aria-label="Name" value={name} maxLength={120} spellCheck={false} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); done(); } }} />
        {text && <p className="quiet">{text}</p>}
      </div>
    </Sheet>
  );
}

function SettingsSheet() {
  const s = useEditorShallow((x) => ({ magnet: x.magnet, link: x.link, snap: x.snap, skim: x.skim, guides: x.guides, rows: x.rows }));
  return (
    <Sheet title="Settings" width={520} className="settings" onClose={closeDialog} footer={<><span className="grow" /><Button kind="main" onClick={closeDialog}>Done</Button></>}>
      <h4>This project</h4>
      <FormatControls />
      <h4>Editing</h4>
      <Toggle label="Magnet: the main track closes gaps by itself" value={s.magnet} onChange={(magnet) => store.set({ magnet })} />
      <Toggle label="Titles and sounds follow their clip" value={s.link} onChange={(link) => store.set({ link })} />
      <Toggle label="Snap to cuts, markers and beats" value={s.snap} onChange={(snap) => store.set({ snap })} />
      <Toggle label="Skim: look around by moving the pointer" value={s.skim} onChange={(skim) => store.set({ skim })} />
      <Toggle label="Show safe areas and grid" value={s.guides} onChange={(guides) => store.set({ guides })} />
      <Row label="Track height"><Segmented label="Track height" value={s.rows} onChange={(rows) => store.set({ rows })} options={[{ id: 's', label: 'Small' }, { id: 'm', label: 'Medium' }, { id: 'l', label: 'Large' }]} /></Row>
    </Sheet>
  );
}

/** Name, colour and kind of a marker, next to its flag. */
function MarkerEditor() {
  const [open, setOpen] = useState<{ id: string; anchor: Anchor } | null>(null);
  const p = useEditor((s) => s.doc);
  useEffect(() => {
    const show = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      // A new flag appears with the next drawing.
      requestAnimationFrame(() => { const flag = document.querySelector(`[data-marker="${CSS.escape(id)}"]`); if (flag) setOpen({ id, anchor: anchorOf(flag) }); });
    };
    window.addEventListener('kerf:marker', show);
    return () => window.removeEventListener('kerf:marker', show);
  }, []);
  const marker = open && p.markers?.find((m) => m.id === open.id);
  if (!open || !marker) return null;
  const change = (label: string, part: Partial<Marker>) => edit(label, (q) => ({ ...q, markers: q.markers?.map((m) => (m.id === marker.id ? { ...m, ...part } : m)) }), { key: `marker:${marker.id}` });
  const close = () => setOpen(null);
  const own = p.audio.find((a) => a.id === marker.on);
  const sound = own ?? soundsAt(p, marker.t)[0];
  const ground = !marker.on ? 'picture' : own ? 'sound' : 'time';
  return (
    <Popover anchor={open.anchor} side="bottom" className="markeredit" label="Marker" onClose={close}>
      <div className="line"><span className="mono quiet grow">{formatTimecode(marker.t, exactFps(p.fps))}</span><IconButton small label="Delete" onClick={() => { close(); edit('Delete marker', (q) => ({ ...q, markers: q.markers?.filter((m) => m.id !== marker.id) })); }}><Trash2 size={13} /></IconButton></div>
      <input className="field" autoFocus aria-label="Name" placeholder={marker.chapter ? 'Name of the chapter' : 'Note'} value={marker.name} maxLength={200} onFocus={(e) => e.target.select()} onChange={(e) => change('Name marker', { name: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') { e.stopPropagation(); close(); } }} />
      <Segmented label="Kind" value={marker.chapter ? 'chapter' : 'marker'} onChange={(kind) => change('Change marker', kind === 'chapter' ? { chapter: true, on: undefined } : { chapter: undefined })} options={[{ id: 'marker', label: 'Marker' }, { id: 'chapter', label: 'Chapter', tip: 'Shown to viewers on YouTube and in many players' }]} />
      <div className="stack">
        <small>Goes along with</small>
        <Segmented
          label="Goes along with" value={ground} onChange={(to) => change('Change marker', { on: to === 'picture' ? undefined : to === 'sound' ? sound?.id : FIXED })}
          options={[
            { id: 'picture', label: 'Picture', tip: 'It moves up when something before it is cut out' },
            ...(sound ? [{ id: 'sound' as const, label: 'Sound', tip: `It stays on “${mediaOf(sound.mediaId)?.name ?? 'the sound'}”` }] : []),
            { id: 'time', label: 'Nothing', tip: 'It always stays at its time' },
          ]}
        />
      </div>
      <div className="swatches">{MARKER_COLORS.map((c) => <button key={c} type="button" className="swatch" aria-label={`Colour ${c}`} aria-pressed={(marker.color ?? MARKER_COLORS[0]) === c} style={{ '--c': c } as React.CSSProperties} onClick={() => change('Colour marker', { color: c })} />)}</div>
    </Popover>
  );
}
