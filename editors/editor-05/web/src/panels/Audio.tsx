import { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MoreHorizontal, Pause, Play, Plus, Volume2 } from 'lucide-react';
import type { Clip, MediaItem } from '../../../shared/model/types.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { canReplace } from '../edit/ops.ts';
import { player } from '../engine/index.ts';
import { api, mediaUrl, type BuiltInSound } from '../lib/api.ts';
import { Store, useStore } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { addToTimeline, pickFiles } from '../state/actions.ts';
import { keysOf } from '../state/commands.ts';
import { openDialog, openSource, toast, useEditorShallow } from '../state/editor.ts';
import { addMedia } from '../state/library.ts';
import { drawWave } from '../timeline/ClipView.tsx';
import { mediaIncoming } from '../timeline/gestures.ts';
import { waveOf } from '../timeline/pictures.ts';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { Button, IconButton, SearchField, Segmented } from '../ui/kit.tsx';
import { dragOut } from './drag.tsx';
import { mediaMenu, RenameField, Uploads, useUsed } from './Media.tsx';

type Tab = 'music' | 'effect' | 'files';

// ---- listening to a built-in sound -----------------------------------------------------------

const heard = new Store<{ id: string | null; part: number }>({ id: null, part: 0 });
const speaker = new Audio();
const stop = (): void => { speaker.pause(); heard.set({ id: null, part: 0 }); };
speaker.addEventListener('ended', stop);
player.state.subscribe(() => { if (player.state.get().playing && heard.get().id) stop(); });
const follow = (): void => {
  if (!heard.get().id) return;
  heard.set({ part: speaker.duration > 0 ? speaker.currentTime / speaker.duration : 0 });
  requestAnimationFrame(follow);
};
function listen(id: string, from = 0, url = `/api/sounds/${id}/file`): void {
  if (heard.get().id === id && from === 0) { stop(); return; }
  player.pause();
  const { volume, muted } = player.state.get();
  speaker.volume = muted ? 0 : volume ** 2;
  const start = () => { if (from > 0) speaker.currentTime = from * speaker.duration; };
  if (heard.get().id !== id) { speaker.src = url; speaker.addEventListener('loadedmetadata', start, { once: true }); } else start();
  heard.set({ id, part: from });
  speaker.play().then(follow, () => { stop(); toast('This sound cannot be played in this browser. It still works in your video.', 'bad'); });
}

/** A built-in sound becomes a normal file of the library the first time it is used. */
async function adopt(id: string): Promise<MediaItem> {
  try {
    const media = await api.useSound(id);
    addMedia(media);
    return media;
  } catch (error) { toast((error as Error).message, 'bad'); throw error; }
}
const use = (id: string): void => { void adopt(id).then((m) => addToTimeline([m], 'insert'), () => undefined); };

let known: BuiltInSound[] | null = null;

export function AudioPanel() {
  const [files, setFiles] = useState(0);
  return (
    <>
      <div className="head">
        <h2>Audio</h2>
        <Button small onClick={() => openDialog({ kind: 'record', what: 'voice' })} data-keys={keysOf('voice')} data-tip="Record a voice-over"><Mic size={14} />Record</Button>
        <Button small kind="main" onClick={() => { setFiles((n) => n + 1); void pickFiles(); }}><Plus size={14} />Import</Button>
      </div>
      <SoundBrowser key={files} files={files > 0} />
    </>
  );
}

/** Takes a sound somewhere else than to the timeline. */
type Pick = (media: MediaItem) => void;

/** Music, effects and the sounds that were imported. With `pick` one of them is chosen instead of added. */
export function SoundBrowser({ pick, files: wanted }: { pick?: Pick; files?: boolean }) {
  const { media, uploads } = useEditorShallow((s) => ({ media: s.media, uploads: s.uploads }));
  const files = useMemo(() => [...media.values()].filter((m) => m.type === 'audio' && !m.details?.library).reverse(), [media]);
  const [tab, setTab] = useState<Tab>(files.length > 0 || wanted ? 'files' : 'music');
  const [sounds, setSounds] = useState(known);
  const [find, setFind] = useState('');
  const [group, setGroup] = useState<string | null>(null);
  const used = useUsed();
  useEffect(() => { if (!known) void api.sounds().then((list) => { known = list; setSounds(list); }, () => setSounds([])); return stop; }, []);

  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const mine = (sounds ?? []).filter((s) => s.kind === tab);
  const groups = [...new Set(mine.map((s) => s.group))];
  const list = mine.filter((s) => (!group || s.group === group) && fits(`${s.name} ${s.group}`));
  const own = files.filter((m) => fits(m.name));
  return (
    <>
      <div className="tools">
        <Segmented label="Sounds" value={tab} onChange={(t) => { setTab(t); setGroup(null); stop(); }} options={[{ id: 'music', label: 'Music' }, { id: 'effect', label: 'Effects' }, { id: 'files', label: 'Your files' }]} />
        <SearchField value={find} onChange={setFind} placeholder={tab === 'files' ? 'Search your sounds' : tab === 'music' ? 'Search music' : 'Search effects'} />
        {tab !== 'files' && groups.length > 1 && !find && (
          <div className="chips">{[null, ...groups].map((g) => <button key={g ?? 'all'} type="button" className="chip" aria-pressed={group === g} onClick={() => setGroup(g)}>{g ?? 'All'}</button>)}</div>
        )}
      </div>
      <div className="scroll">
        {tab === 'files' ? (
          <>
            {!pick && <Uploads uploads={uploads} />}
            {own.length === 0 && uploads.length === 0 && <div className="empty"><Volume2 size={22} /><strong>{files.length > 0 ? 'No sound matches' : 'No sound files yet'}</strong>{files.length === 0 && <>Import music and recordings, or record your voice.</>}</div>}
            <ul className="sounds">{own.map((m) => <FileRow key={m.id} media={m} used={used.has(m.id)} pick={pick} />)}</ul>
          </>
        ) : (
          <>
            {sounds && list.length === 0 && <div className="empty">No sound matches.</div>}
            <ul className="sounds">{list.map((s) => <SoundRow key={s.id} sound={s} pick={pick} />)}</ul>
            {sounds && list.length > 0 && !pick && <p className="note">All sounds were made for this editor. You can use them in every video, also when you earn money with it.</p>}
          </>
        )}
      </div>
    </>
  );
}

function SoundRow({ sound, pick }: { sound: BuiltInSound; pick?: Pick }) {
  const part = useStore(heard, (h) => (h.id === sound.id ? h.part : null));
  const on = part !== null;
  const wave = sound.wave ?? [];
  const media = useRef<Promise<MediaItem> | null>(null);
  const get = () => (media.current ??= adopt(sound.id).catch((error: unknown) => { media.current = null; throw error; }));
  const take = () => (pick ? void get().then(pick, () => undefined) : use(sound.id));
  return (
    <li className={cx('sound', on && 'on')} onDoubleClick={take}
      onPointerDown={(e) => {
        if (e.button !== 0 || (e.target as Element).closest('button.add')) return;
        const bar = (e.target as Element).closest('.wave')?.getBoundingClientRect();
        const click = () => listen(sound.id, on && bar ? Math.max(0.001, (e.clientX - bar.left) / bar.width) : 0);
        if (pick) click();
        else dragOut(e, { label: sound.name, incoming: () => get().then((m) => mediaIncoming([m])), click, swap: { fits: (x) => x.list === 'audio', media: get } });
      }}>
      <button type="button" className="listen" aria-label={on ? `Stop ${sound.name}` : `Listen to ${sound.name}`} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); listen(sound.id); } }}>{on ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}</button>
      <div className="grow">
        <div className="top"><span className="cutoff">{sound.name}</span><span className="mono">{sound.bpm ? `${sound.bpm} bpm · ` : ''}{formatDuration(sound.duration, sound.duration < 10 ? 1 : 0)}</span></div>
        <svg className="wave" viewBox={`0 0 ${wave.length * 3} 20`} preserveAspectRatio="none" aria-hidden="true">
          {wave.map((v, i) => <rect key={i} className={on && i / wave.length <= part ? 'past' : undefined} x={i * 3} width={2} y={10 - Math.max(0.6, v * 9.5)} height={Math.max(1.2, v * 19)} />)}
        </svg>
      </div>
      {pick ? <Button small className="add" aria-label={`Use ${sound.name}`} onClick={take}>Use</Button> : <IconButton small className="add" label="Add at the playhead" onClick={take}><Plus size={15} /></IconButton>}
    </li>
  );
}

function FileRow({ media, used, pick }: { media: MediaItem; used: boolean; pick?: Pick }) {
  const on = useStore(heard, (h) => h.id === media.id);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [version, redraw] = useState(0);
  const [renaming, setRenaming] = useState(false);
  useEffect(() => waveOf(media, false).listen(() => redraw((n) => n + 1)), [media]);
  useEffect(() => {
    const el = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    const width = el.clientWidth;
    el.width = width * ratio;
    el.height = 20 * ratio;
    const g = el.getContext('2d')!;
    g.scale(ratio, ratio);
    const whole: Clip = { id: 'wave', mediaId: media.id, start: 0, in: 0, out: media.duration ?? 1, volume: 1, fadeIn: 0, fadeOut: 0 };
    drawWave(g, whole, media, width / (media.duration ?? 1), 0, width, 0, 20, false, 'audio');
  }, [media, version]);
  const menu = (at: Parameters<typeof openMenu>[0]) => openMenu(at, mediaMenu(media, [media], () => setRenaming(true), used));
  const hear = () => { if (pick) listen(media.id, 0, mediaUrl(media.id, 'file')); else { openSource(media.id); void player.play(); } };
  const take = () => (pick ? pick(media) : addToTimeline([media], 'insert'));
  return (
    <li className={cx('sound', on && 'on')} onContextMenu={(e) => { e.preventDefault(); if (!pick) menu(e); }} onDoubleClick={take}
      onPointerDown={(e) => { if (e.button !== 0 || (e.target as Element).closest('button.add, input')) return; if (pick) hear(); else dragOut(e, { label: media.name, incoming: () => mediaIncoming([media]), click: hear, swap: { fits: (x) => canReplace(x, media), media: () => media } }); }}>
      <button type="button" className="listen" aria-label={on ? `Stop ${media.name}` : `Listen to ${media.name}`} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); hear(); } }}>{on ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}</button>
      <div className="grow">
        <div className="top">{renaming ? <RenameField media={media} onDone={() => setRenaming(false)} /> : <span className="cutoff">{media.name}</span>}<span className="mono">{formatDuration(media.duration ?? 0, 0)}</span></div>
        <canvas ref={canvas} className="wave" />
      </div>
      {pick ? <Button small className="add" aria-label={`Use ${media.name}`} onClick={take}>Use</Button> : (
        <span className="ends">
          <IconButton small className="add" label="Add at the playhead" onClick={take}><Plus size={15} /></IconButton>
          <IconButton small className="add" label="More" onClick={(e) => menu(anchorOf(e.currentTarget))}><MoreHorizontal size={14} /></IconButton>
        </span>
      )}
    </li>
  );
}
