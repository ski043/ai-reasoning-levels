import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Bookmark, Captions, Check, Clapperboard, Download, FileVideo, Film, MoreHorizontal, Repeat, TriangleAlert, X } from 'lucide-react';
import type { ExportDetails, ExportFormat, ExportQuality } from '../../../shared/model/types.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { cursor, player, projectLength } from '../engine/index.ts';
import { toSrt } from '../edit/captions.ts';
import { gaps } from '../edit/ops.ts';
import { chapterText } from '../edit/marks.ts';
import { copyChapters } from '../inspector/Project.tsx';
import { cx, download, formatBytes, saveText, timeAgo } from '../lib/util.ts';
import { closeGaps } from '../state/actions.ts';
import { closeDialog, edit, useEditorShallow } from '../state/editor.ts';
import { cancelExport, discardExport, isActive, startExport } from '../state/exporting.ts';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { Button, IconButton, Progress, Segmented, Sheet } from '../ui/kit.tsx';

/** Settings of the finished video, running exports, and everything that is ready. */

const FORMATS: readonly { id: ExportFormat; name: string; note: string; icon: React.ReactNode }[] = [
  { id: 'mp4', name: 'MP4', note: 'Plays everywhere. Right for YouTube.', icon: <Clapperboard size={17} /> },
  { id: 'hevc', name: 'MP4 with HEVC', note: 'Smaller file for newer devices.', icon: <FileVideo size={17} /> },
  { id: 'prores', name: 'ProRes', note: 'Very large. To go on editing elsewhere.', icon: <Film size={17} /> },
  { id: 'gif', name: 'GIF', note: 'A short loop without sound.', icon: <Repeat size={17} /> },
  { id: 'mp3', name: 'MP3', note: 'Only the sound.', icon: <AudioLines size={17} /> },
  { id: 'wav', name: 'WAV', note: 'Only the sound, not compressed.', icon: <AudioLines size={17} /> },
];
const NAMES = Object.fromEntries(FORMATS.map((f) => [f.id, f.name])) as Record<ExportFormat, string>;
const QUALITY: Record<ExportQuality, string> = {
  draft: 'Quick to make, for a first look.',
  standard: 'Looks like the original. Right for almost everything.',
  high: 'The best picture. Takes longer and makes a larger file.',
};
const SHORT = [2160, 1440, 1080, 720, 480, 360];

interface Wishes { format: ExportFormat; quality: ExportQuality; short: number | null }
const remembered = (): Wishes => {
  try {
    const saved = JSON.parse(localStorage.getItem('kerf:export') ?? '') as Wishes;
    if (saved.format in NAMES && saved.quality in QUALITY) return { ...saved, short: null };
  } catch { /* the first time */ }
  return { format: 'mp4', quality: 'standard', short: null };
};

export function ExportSheet() {
  const s = useEditorShallow((x) => ({ p: x.doc, exports: x.exports, range: x.range }));
  const { p } = s;
  const [w, setW] = useState(remembered);
  const [part, setPart] = useState<'all' | 'range'>('all');
  const [busy, setBusy] = useState(false);
  const [others, setOthers] = useState(false);
  const length = projectLength();
  const marked = s.range.from !== null || s.range.to !== null;
  const range = part === 'range' && marked ? { from: s.range.from ?? 0, to: Math.min(length, s.range.to ?? length) } : null;
  const seconds = range ? range.to - range.from : length;
  const sound = w.format === 'mp3' || w.format === 'wav';
  const own = Math.min(p.width, p.height);
  const short = w.short ?? (w.format === 'gif' ? Math.min(480, own) : own);
  const size = (n: number) => { const k = n / own; const even = (v: number) => Math.max(2, Math.round((v * k) / 2) * 2); return n === own ? { width: p.width, height: p.height } : { width: even(p.width), height: even(p.height) }; };
  const out = size(short);
  const set = (part: Partial<Wishes>) => setW((x) => {
    const next = { ...x, ...part, ...(part.format && part.format !== x.format ? { short: null } : {}) };
    try { localStorage.setItem('kerf:export', JSON.stringify(next)); } catch { /* private window */ }
    return next;
  });
  const running = s.exports.filter(isActive);
  const ready = s.exports.filter((e) => !isActive(e) && e.status !== 'cancelled' && (others || e.projectId === p.id));
  const hidden = s.exports.filter((e) => e.status === 'done' && e.projectId !== p.id).length;
  const start = async () => {
    setBusy(true);
    await startExport({ format: w.format, quality: w.quality, ...(sound || out.height === p.height ? {} : { height: out.height }), ...(range ? { range } : {}) });
    setBusy(false);
  };
  return (
    <Sheet title="Export" width={860} className="exporting" onClose={closeDialog}
      footer={(
        <>
          <span className="quiet grow cutoff">{length <= 0 ? 'Put something on the timeline first.' : sound ? `${formatDuration(seconds)} of sound` : `${out.width} × ${out.height} · ${p.fps} fps · ${formatDuration(seconds)}`}</span>
          <Button onClick={closeDialog}>Close</Button>
          <Button kind="main" disabled={busy || seconds <= 0} onClick={() => void start()}>{busy ? 'Starting…' : 'Export'}</Button>
        </>
      )}>
      <div className="twohalves">
        <div className="stackup">
          <label className="named">Name<NameField /></label>
          <div className="named">Format
            <div className="formats" role="group" aria-label="Format">
              {FORMATS.map((f) => (
                <button key={f.id} type="button" aria-pressed={w.format === f.id} onClick={() => set({ format: f.id })}>{f.icon}<strong>{f.name}</strong><span>{f.note}</span></button>
              ))}
            </div>
          </div>
          {w.format !== 'wav' && w.format !== 'gif' && (
            <div className="named">Quality
              <Segmented label="Quality" value={w.quality} onChange={(quality) => set({ quality })} options={[{ id: 'draft', label: 'Draft' }, { id: 'standard', label: 'Standard' }, { id: 'high', label: 'Best' }]} />
              <small>{QUALITY[w.quality]}</small>
            </div>
          )}
          {!sound && (
            <label className="named">Size
              <select className="field" value={short} onChange={(e) => set({ short: Number(e.target.value) })}>
                {[...new Set([own, ...SHORT])].sort((a, b) => b - a).map((n) => { const d = size(n); return <option key={n} value={n}>{d.width} × {d.height}{n === own ? '  (like the project)' : n > own ? '  (enlarged)' : ''}</option>; })}
              </select>
            </label>
          )}
          {marked && (
            <div className="named">Part
              <Segmented label="Part" value={part} onChange={setPart} options={[{ id: 'all', label: 'Everything' }, { id: 'range', label: 'Marked range' }]} />
            </div>
          )}
        </div>
        <div className="stackup">
          {running.length > 0 ? running.map((e) => <Running key={e.id} job={e} here={e.projectId === p.id} />) : <Still />}
          <Notes />
          {ready.length > 0 && (
            <div className="named">Finished
              <ul className="finished">{ready.slice(0, 30).map((e, i) => <Finished key={e.id} job={e} large={i === 0 && running.length === 0} />)}</ul>
            </div>
          )}
          {hidden > 0 && !others && <Button small kind="plain" onClick={() => setOthers(true)}>Show {hidden} from other projects</Button>}
        </div>
      </div>
    </Sheet>
  );
}

function NameField() {
  const name = useEditorShallow((s) => s.doc.name);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => { const next = draft?.trim(); setDraft(null); if (next && next !== name) edit('Rename project', (p) => ({ ...p, name: next })); };
  return <input className="field" value={draft ?? name} maxLength={200} onFocus={(e) => e.target.select()} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />;
}

/** The picture at the playhead, as it will be in the video. */
function Still() {
  const p = useEditorShallow((s) => s.doc);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (projectLength() <= 0) return;
    let made = '';
    let gone = false;
    void player.still(Math.min(cursor.value, Math.max(0, projectLength() - 0.05)), Math.min(540, p.height), 'image/jpeg').then((blob) => { if (blob && !gone) setUrl(made = URL.createObjectURL(blob)); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [p]);
  return <div className="stillbox" style={{ aspectRatio: `${p.width} / ${p.height}` }}>{url && <img src={url} alt="Picture at the playhead" />}</div>;
}

/** Things people often want to know before they export. */
function Notes() {
  const p = useEditorShallow((s) => s.doc);
  const holes = useMemo(() => gaps(p), [p]);
  const chapters = chapterText(p);
  const cues = p.captions?.cues ?? [];
  const off = [...p.clips, ...(p.overlays ?? [])].filter((c) => c.disabled).length;
  return (
    <div className="notes">
      {holes.length > 0 && <p><TriangleAlert size={14} /><span className="grow">{holes.length === 1 ? 'There is a gap' : `There are ${holes.length} gaps`} between the clips. {holes.length === 1 ? 'It stays' : 'They stay'} black.</span><Button small onClick={closeGaps}>Close {holes.length === 1 ? 'it' : 'them'}</Button></p>}
      {off > 0 && <p><TriangleAlert size={14} /><span className="grow">{off === 1 ? 'One clip is' : `${off} clips are`} turned off and will be missing.</span></p>}
      {chapters && <p><Bookmark size={14} /><span className="grow">Chapters for the description of your video</span><Button small onClick={() => void copyChapters(p)}>Copy</Button></p>}
      {cues.length > 0 && <p><Captions size={14} /><span className="grow">{p.captions?.hidden ? 'Captions are hidden in the picture.' : 'Captions are part of the picture.'} They also exist as a file.</span><Button small onClick={() => saveText(toSrt(cues), `${p.name}.srt`)}>Save .srt</Button></p>}
    </div>
  );
}

/** How long it still takes, judged by the speed so far. */
function useRemaining(job: ExportDetails): number | null {
  const first = useRef<{ at: number; part: number } | null>(null);
  if (job.status === 'running' && !first.current && job.progress > 0) first.current = { at: performance.now(), part: job.progress };
  if (!first.current) return null;
  const spent = (performance.now() - first.current.at) / 1000;
  const done = job.progress - first.current.part;
  return spent > 1.5 && done > 0.01 ? ((1 - job.progress) * spent) / done : null;
}

function Running({ job, here }: { job: ExportDetails; here: boolean }) {
  const left = useRemaining(job);
  const words = job.status === 'queued' ? 'Waiting for its turn' : left === null ? 'Working…' : left < 6 ? 'Almost done' : left < 90 ? `About ${Math.round(left / 5) * 5} seconds left` : `About ${Math.round(left / 60)} minutes left`;
  return (
    <div className="running">
      <div className="line"><strong className="grow cutoff">{job.name}</strong><span className="mono">{Math.floor(job.progress * 100)} %</span></div>
      <Progress value={job.progress} />
      <div className="line"><span className="quiet grow">{words}{here ? '' : ' · another project'}</span><Button small kind="plain" onClick={() => void cancelExport(job.id)}><X size={13} />Cancel</Button></div>
      <p className="quiet">You can go on editing or close this window. The server keeps working.</p>
    </div>
  );
}

function Finished({ job, large }: { job: ExportDetails; large: boolean }) {
  const file = `/api/exports/${job.id}/file`;
  const [open, setOpen] = useState(large);
  // The newest one opens by itself as soon as it is ready.
  useEffect(() => { if (large) setOpen(true); }, [large]);
  const sound = job.format === 'mp3' || job.format === 'wav';
  if (job.status === 'failed') {
    return <li className="failed"><TriangleAlert size={15} /><span className="grow"><strong>{job.name}</strong><small>{job.error}</small></span><IconButton small label="Remove from the list" onClick={() => void discardExport(job.id)}><X size={14} /></IconButton></li>;
  }
  return (
    <li className={cx(open && 'open')}>
      {open && (job.format === 'gif' ? <img src={file} alt={job.name} /> : sound ? <audio controls src={file} /> : job.format === 'prores' ? null : <video controls playsInline preload="metadata" src={file} style={{ aspectRatio: `${job.width} / ${job.height}` }} />)}
      <div className="line">
        <Check size={15} className="ok" />
        <button type="button" className="grow words" aria-expanded={open} onClick={() => setOpen(!open)}>
          <strong className="cutoff">{job.name}</strong>
          <small>{NAMES[job.format]}{sound ? '' : ` · ${job.width} × ${job.height}`} · {formatDuration(job.duration, 0)} · {formatBytes(job.size ?? 0)} · {timeAgo(job.finishedAt ?? job.createdAt)}</small>
        </button>
        <Button small kind={large ? 'main' : undefined} onClick={() => download(`${file}?download`)}><Download size={14} />Download</Button>
        <IconButton small label="More" onClick={(e) => openMenu(anchorOf(e.currentTarget), [{ label: 'Delete this file', bad: true, run: () => void discardExport(job.id) }], 'end')}><MoreHorizontal size={14} /></IconButton>
      </div>
    </li>
  );
}
