import { Film, Image, Import, Music } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Clip, MediaItem } from '@shared/types';
import { findItem, MAX_SPEED, MIN_SPEED, replaceMedia, setAverageSpeed, setProps, setTrack } from '../edit/ops';
import { useMediaList } from '../state/hooks';
import { begin, cancel, commit, end, getProject, getSelectedItems, select, update } from '../state/store';
import { ACCEPT, importFiles } from '../state/uploads';
import { urls } from '../state/api';
import { Button, Checkbox, Dialog, EmptyState, formatDuration, SearchField, SliderField, TextField, Tile, TileGrid } from '../ui';
import { openDialog, useDialog } from './dialogs';
import { isCurved, isStill, lengthOf, nameOf, PERCENT_FROM, speedNow } from './facts';
import { currentLayout, rowName } from './layout';
import { SilenceDialog } from './SilenceDialog';
import { lasting } from './text';
import css from './Dialogs.module.css';

const close = () => openDialog(null);

export function TimelineDialogs() {
  const d = useDialog();
  switch (d?.kind) {
    case 'silence': return <SilenceDialog id={d.id} onClose={close} />;
    case 'replace': return <ReplaceDialog id={d.id} />;
    case 'speed': return <SpeedDialog id={d.id} />;
    case 'rename': return <RenameItem id={d.id} />;
    case 'renameTrack': return <RenameTrack id={d.id} />;
    default: return null;
  }
}

// ---------------------------------------------------------------- names

function NameDialog({ title, name, placeholder, detail, onSave }: { title: string; name: string; placeholder: string; detail?: string; onSave(name: string): void }) {
  const [text, setText] = useState(name);
  const save = () => { onSave(text.trim()); close(); };
  return (
    <Dialog open size="s" onOpenChange={(o) => { if (!o) close(); }} title={title} description={detail} footer={<><Button size="l" variant="secondary" onClick={close}>Cancel</Button><Button size="l" variant="primary" onClick={save}>Rename</Button></>}>
      <TextField size="l" label="Name" value={text} placeholder={placeholder} selectOnFocus autoFocus onChange={setText} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} />
    </Dialog>
  );
}
function RenameItem({ id }: { id: string }) {
  const item = useMemo(() => { const p = getProject(); return p && findItem(p, id)?.item; }, [id]);
  if (!item) return null;
  const { name: _, ...plain } = item;
  return <NameDialog title="Rename" name={item.name ?? nameOf(item)} placeholder={nameOf(plain as typeof item)} detail="Only here on the timeline. The file keeps its name." onSave={(name) => commit('Rename', (p) => setProps(p, [id], { name: name && name !== nameOf(plain as typeof item) ? name : undefined }))} />;
}
function RenameTrack({ id }: { id: string }) {
  const row = useMemo(() => currentLayout()?.rows.find((r) => r.key === id), [id]);
  if (!row) return null;
  const usual = rowName({ ...row, meta: {} });
  return <NameDialog title="Rename track" name={rowName(row)} placeholder={usual} onSave={(name) => commit('Rename track', (p) => setTrack(p, id, { name: name && name !== usual ? name : undefined }))} />;
}

// ---------------------------------------------------------------- speed

function SpeedDialog({ id }: { id: string }) {
  const number = useRef<HTMLElement>(null);
  const items = useMemo(() => { const p = getProject()!, chosen = getSelectedItems().filter((x) => !isStill(x.item)); return chosen.some((x) => x.id === id) ? chosen : [findItem(p, id)].filter((x) => x !== undefined); }, [id]);
  const first = items[0]?.item as Clip | undefined;
  const [speed, setNow] = useState(first ? speedNow(first) : 1), [keep, setKeep] = useState(first?.keepPitch !== false);
  // The timeline behind the dialog already shows the result.
  useEffect(() => { begin('Change speed'); return cancel; }, []);
  if (!first) return null;
  const ids = items.map((x) => x.id), natural = lengthOf(first) * speedNow(first);
  const show = (s: number, k: boolean) => { setNow(s); setKeep(k); update((p, ctx) => setProps(setAverageSpeed(p, ctx, ids, s), ids, { keepPitch: k ? undefined : false })); };
  const done = () => { end(); close(); };
  // Leaving the field takes over what was typed.
  const onKey = (e: KeyboardEvent) => { if (e.key !== 'Enter' || e.target !== number.current) return; e.preventDefault(); e.stopPropagation(); number.current.blur(); done(); };
  return (
    <Dialog
      open size="s" title="Speed" initialFocus={number} onOpenChange={(o) => { if (!o) close(); }}
      description={items.length === 1 ? `${nameOf(first)}: ${lasting(natural)} become ${lasting(natural / speed)}` : `${items.length} items`}
      footer={<><Button size="l" variant="secondary" onClick={close}>Cancel</Button><Button size="l" variant="primary" onClick={done}>Set speed</Button></>}
    >
      <div ref={(el) => { number.current = el?.querySelector<HTMLElement>('[role="spinbutton"]') ?? null; }} className={css.speed} onKeyDownCapture={onKey}>
        <SliderField label={isCurved(first) ? 'Average' : 'Speed'} unit="×" min={MIN_SPEED} max={MAX_SPEED} step={0.01} curve="log" percentFrom={PERCENT_FROM} value={speed} defaultValue={1} origin={1} changed={false} snaps={[0.25, 0.5, 1, 2, 4, 8]} onChange={(s) => show(s, keep)} />
        <Checkbox checked={keep} onChange={(k) => show(speed, k)}>Keep the pitch of voices and music</Checkbox>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------- another file

const ICONS = { video: Film, image: Image, audio: Music };

function ReplaceDialog({ id }: { id: string }) {
  const x = useMemo(() => { const p = getProject(); return p ? findItem(p, id) : undefined; }, [id]);
  const media = useMediaList(), [search, setSearch] = useState(''), [chosen, setChosen] = useState<string | null>(null), input = useRef<HTMLInputElement>(null), open = useRef(false);
  useEffect(() => { open.current = true; return () => { open.current = false; }; }, []);
  if (!x) return null;
  const now = (x.item as Clip).mediaId, fits = (m: MediaItem) => (x.kind === 'audio' ? m.hasAudio : m.type !== 'audio');
  const list = [...media].reverse().filter((m) => m.id !== now && fits(m) && m.name.toLowerCase().includes(search.trim().toLowerCase()));
  const use = (mediaId: string | null) => { if (mediaId) commit('Replace file', (p, ctx) => replaceMedia(p, ctx, id, mediaId)); select([id]); close(); };
  const importOne = async (files: FileList | null) => {
    if (!files?.length) return;
    const [item] = await importFiles([files[0]]);
    // Who has closed this window in the meantime does not want it any more.
    if (open.current && item && fits(item)) use(item.id);
  };
  return (
    <Dialog
      open title="Replace file" description={`Place, length, effects and keyframes of “${nameOf(x.item)}” stay.`} onOpenChange={(o) => { if (!o) close(); }}
      footerStart={<Button size="l" variant="quiet" icon={Import} onClick={() => input.current?.click()}>Import a file</Button>}
      footer={<><Button size="l" variant="secondary" onClick={close}>Cancel</Button><Button size="l" variant="primary" disabled={!chosen} onClick={() => use(chosen)}>Replace</Button></>}
    >
      <input ref={input} type="file" accept={ACCEPT} hidden onChange={(e) => void importOne(e.target.files)} />
      <div className={css.replace}>
        <SearchField value={search} onChange={setSearch} placeholder="Search your files" label="Search files" />
        <div className={css.files}>
          {list.length ? (
            <TileGrid label="Files" minWidth={112}>
              {list.map((m) => (
                <Tile key={m.id} title={m.name} thumb={m.type === 'audio' ? undefined : urls.poster(m.id)} icon={ICONS[m.type]} meta={m.duration ? formatDuration(m.duration) : undefined} selected={m.id === chosen} onSelect={() => setChosen(m.id)} onOpen={() => use(m.id)} />
              ))}
            </TileGrid>
          ) : <EmptyState title={search ? 'No file with that name' : 'No other file fits here'} detail="Import one from your computer." />}
        </div>
      </div>
    </Dialog>
  );
}
