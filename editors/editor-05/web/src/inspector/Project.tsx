import { useMemo } from 'react';
import { Bookmark, Copy, Flag, Headphones, Trash2, Volume2, VolumeX } from 'lucide-react';
import type { Marker, Project } from '../../../shared/model/types.ts';
import { exactFps, formatDuration, formatTimecode } from '../../../shared/timeline/time.ts';
import { projectLength } from '../engine/index.ts';
import { chaptersShown, chapterText, stamp } from '../edit/marks.ts';
import { isSound, type Row as TrackRow } from '../edit/model.ts';
import * as ops from '../edit/ops.ts';
import { cx } from '../lib/util.ts';
import { addMarker, changeFormat, goTo } from '../state/actions.ts';
import { edit, toast, useEditor } from '../state/editor.ts';
import { live } from '../state/live.ts';
import { rowsOf } from '../timeline/rows.ts';
import { MARKER_COLORS } from '../timeline/Ruler.tsx';
import { Button, ColorField, IconButton, NumberField, Param, Row, Section } from '../ui/kit.tsx';
import { Select } from './parts.tsx';

/** Format of the video, sound mix and chapters: shown while nothing is selected. */

const FORMATS: readonly { id: string; label: string; w: number; h: number }[] = [
  { id: '16:9', label: 'Wide 16:9 (YouTube)', w: 16, h: 9 }, { id: '9:16', label: 'Upright 9:16 (Shorts)', w: 9, h: 16 }, { id: '1:1', label: 'Square 1:1', w: 1, h: 1 },
  { id: '4:5', label: 'Portrait 4:5 (Instagram)', w: 4, h: 5 }, { id: '4:3', label: 'Classic 4:3', w: 4, h: 3 }, { id: '21:9', label: 'Cinema 21:9', w: 21, h: 9 },
];
const SIZES = [720, 1080, 1440, 2160] as const;
const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 120] as const;
const even = (n: number): number => Math.max(16, Math.round(n / 2) * 2);

const formatOf = (p: Pick<Project, 'width' | 'height'>): string => FORMATS.find((f) => Math.abs(p.width / p.height / (f.w / f.h) - 1) < 0.02)?.id ?? 'own';
const sizeFor = (id: string, short: number): { width: number; height: number } => {
  const f = FORMATS.find((x) => x.id === id)!;
  return f.w >= f.h ? { width: even((short * f.w) / f.h), height: short } : { width: short, height: even((short * f.h) / f.w) };
};

/** Also used by the settings window. */
export function FormatControls() {
  const p = useEditor((s) => s.doc);
  const format = formatOf(p);
  const short = Math.min(p.width, p.height);
  return (
    <>
      <Select label="Format" value={format} options={[...FORMATS.map(({ id, label }) => ({ id, label })), ...(format === 'own' ? [{ id: 'own', label: 'Own size' }] : [])]} onChange={(id) => { if (id !== 'own') changeFormat(sizeFor(id, SIZES.find((x) => x === short) ?? 1080)); }} />
      {format !== 'own' && <Select label="Resolution" value={String(short)} options={[...new Set<number>([...SIZES, short])].sort((a, b) => a - b).map((s) => ({ id: String(s), label: `${sizeFor(format, s).width} × ${sizeFor(format, s).height}${s === 2160 ? '  4K' : s === 1080 ? '  Full HD' : ''}` }))} onChange={(s) => changeFormat(sizeFor(format, Number(s)))} />}
      <Row label="Own size">
        <NumberField label="Width in pixels" value={p.width} min={16} max={8192} step={2} width={66} onChange={(width) => changeFormat({ width: even(width), height: p.height })} />
        <span className="faint">×</span>
        <NumberField label="Height in pixels" value={p.height} min={16} max={8192} step={2} width={66} onChange={(height) => changeFormat({ width: p.width, height: even(height) })} />
      </Row>
      <Select label="Frame rate" value={String(p.fps)} options={[...new Set<number>([...RATES, p.fps])].sort((a, b) => a - b).map((r) => ({ id: String(r), label: `${r} pictures per second` }))} onChange={(r) => edit('Change frame rate', (q) => ops.changeFps(q, Number(r)), { evenLocked: true })} />
      <Row label="Background"><ColorField label="Colour of the background" value={p.background ?? '#000000'} onChange={(background) => live('Change background', 'background', (q) => ({ ...q, background }))} /></Row>
    </>
  );
}

export function ProjectBox() {
  const p = useEditor((s) => s.doc);
  const length = projectLength();
  return (
    <>
      <Section title="Video" id="format"><FormatControls /></Section>
      <Section title="Sound mix" id="mix"><Mix /></Section>
      <Section title="Chapters and markers" id="chapters" extra={<IconButton small label="Add a chapter at the playhead" onClick={() => addMarker(undefined, true)}><Bookmark size={13} /></IconButton>}><Chapters /></Section>
      {length > 0 && (
        <Section title="At a glance" id="facts">
          <dl className="facts">
            <dt>Length</dt><dd className="mono">{formatTimecode(length, exactFps(p.fps))}</dd>
            <dt>Clips</dt><dd>{p.clips.length + (p.overlays?.length ?? 0)}</dd>
            <dt>Titles</dt><dd>{p.titles.length}</dd>
            <dt>Sounds</dt><dd>{p.audio.length}</dd>
            {p.clips.length > 1 && <><dt>A cut every</dt><dd>{formatDuration(p.clips.reduce((sum, c) => sum + (c.out - c.in) / (c.speed ?? 1), 0) / p.clips.length)}</dd></>}
          </dl>
        </Section>
      )}
    </>
  );
}

function Mix() {
  const s = useEditor((x) => x.doc);
  const rows = useMemo(() => { const r = rowsOf(s, 'm'); return [r.main, ...r.audio, ...r.upper.filter((u) => u.entries.some((e) => e.list === 'overlays'))].filter((x) => x.entries.length > 0); }, [s]);
  const track = (row: TrackRow, label: string, change: Partial<NonNullable<Project['tracks']>[string]>) => live(label, `track:${row}`, (p) => ({ ...p, tracks: { ...p.tracks, [row]: { ...p.tracks?.[row], ...change } } }));
  const ducked = [...s.audio, ...s.clips].some((c) => c.audio?.duck);
  const solo = Object.values(s.tracks ?? {}).some((t) => t.solo);
  return (
    <>
      {rows.map(({ row, name }) => {
        const t = s.tracks?.[row] ?? {};
        return (
          <div key={row} className={cx('mixrow', (t.muted || (solo && !t.solo)) && 'silent')}>
            <Param label={name} value={t.volume ?? 1} base={1} max={2} scale={100} unit="%" onChange={(volume) => track(row, 'Change track volume', { volume })} />
            <IconButton small label={t.muted ? `Unmute ${name}` : `Mute ${name}`} on={!!t.muted} onClick={() => track(row, 'Mute track', { muted: t.muted ? undefined : true })}>{t.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}</IconButton>
            {isSound(row) && <IconButton small label={`Listen only to ${name}`} on={!!t.solo} onClick={() => track(row, 'Solo track', { solo: t.solo ? undefined : true })}><Headphones size={13} /></IconButton>}
          </div>
        );
      })}
      <Param label="Everything" value={s.master?.volume ?? 1} base={1} max={2} scale={100} unit="%" onChange={(volume) => live('Change volume', 'master', (p) => ({ ...p, master: { ...p.master, volume } }))} />
      {ducked && <Param label="Room for voice" value={s.master?.duckAmount ?? 0.7} base={0.7} scale={100} unit="%" onChange={(duckAmount) => live('Change ducking', 'duck', (p) => ({ ...p, master: { ...p.master, duckAmount } }))} />}
      <p className="hint">{ducked ? 'Music with “Make room for voices” gets this much quieter while someone speaks.' : 'A limiter keeps the sum of all sounds from distorting.'}</p>
    </>
  );
}

export async function copyChapters(p: Project): Promise<void> {
  const text = chapterText(p);
  if (!text) return toast('The chapters lie after the end of the video.');
  try { await navigator.clipboard.writeText(text); toast('Chapters copied. Paste them into the description of your video.', 'good'); } catch {
    const area = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    toast('Chapters copied. Paste them into the description of your video.', 'good');
  }
}

function Chapters() {
  const p = useEditor((s) => s.doc);
  const markers = p.markers ?? [];
  const change = (m: Marker, patch: Partial<Marker> | null, label: string) => edit(label, (q) => ({ ...q, markers: patch ? q.markers?.map((x) => (x.id === m.id ? { ...x, ...patch } : x)) : q.markers?.filter((x) => x.id !== m.id) }), { key: `marker:${m.id}` });
  if (markers.length === 0) return <p className="hint">Press M for a marker or ⌥M for a chapter while you watch. They go along with the picture when you cut. Chapters can be copied for the video description.</p>;
  return (
    <>
      <ul className="markers">
        {markers.map((m) => (
          <li key={m.id}>
            <button type="button" className="mono" style={{ '--c': m.color ?? MARKER_COLORS[0] } as React.CSSProperties} data-tip="Go there" onClick={() => goTo(m.t)}>{m.chapter ? <Bookmark size={11} fill="currentColor" /> : <Flag size={11} />}{stamp(m.t)}</button>
            <input className="field bare" aria-label="Name" value={m.name} placeholder={m.chapter ? 'Chapter' : 'Note'} onChange={(e) => change(m, { name: e.target.value }, 'Name marker')} />
            <IconButton small label="Delete marker" onClick={() => change(m, null, 'Delete marker')}><Trash2 size={12} /></IconButton>
          </li>
        ))}
      </ul>
      {markers.some((m) => m.chapter) && <Button small wide onClick={() => void copyChapters(p)}><Copy size={13} />Copy chapters for YouTube</Button>}
      {markers.some((m) => m.chapter) && !chaptersShown(p) && <p className="hint">YouTube shows chapters from three on, if each lasts at least 10 seconds.</p>}
    </>
  );
}

