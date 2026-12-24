import { useEffect, useRef } from 'react';
import { ArrowLeftToLine, ArrowRightToLine, Bookmark, Hand, Link2, Magnet, Maximize2, Mic, MousePointer2, MoveHorizontal, Rows3, ScanLine, ScanSearch, Scissors, SquareSplitHorizontal, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import { cx } from '../lib/util.ts';
import { command, keysOf, run, showKeys } from '../state/commands.ts';
import { store, useEditorShallow, type Tool } from '../state/editor.ts';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { IconButton } from '../ui/kit.tsx';
import { maxZoom, minZoom, zoomTo, zoomToFit } from './view.ts';

const TOOLS: { id: Tool; label: string; tip: string; icon: React.ReactNode }[] = [
  { id: 'select', label: 'Select tool', tip: 'Select and move', icon: <MousePointer2 size={15} /> },
  { id: 'trim', label: 'Trim tool', tip: 'Trim: drag a cut to roll it, drag a clip to slip its content', icon: <MoveHorizontal size={15} /> },
  { id: 'blade', label: 'Blade tool', tip: 'Blade: click to cut', icon: <Scissors size={15} /> },
  { id: 'hand', label: 'Hand tool', tip: 'Hand: drag to scroll', icon: <Hand size={15} /> },
];

function Action({ id, icon, label }: { id: string; icon: React.ReactNode; label?: string }) {
  const c = command(id);
  return <IconButton label={label ?? c.label} keys={keysOf(id)} onClick={() => run(id)}>{icon}</IconButton>;
}

export function TimelineBar() {
  const s = useEditorShallow((x) => ({ tool: x.tool, magnet: x.magnet, link: x.link, snap: x.snap, skim: x.skim, rows: x.rows, any: x.selection.size > 0 || x.cut !== null }));
  return (
    <div className="tl-bar">
      <div className="tools" role="group" aria-label="Tools">
        {TOOLS.map((t) => <IconButton key={t.id} label={t.tip} keys={showKeys(command(`tool-${t.id}`).keys?.[0])} on={s.tool === t.id} onClick={() => store.set({ tool: t.id })}>{t.icon}</IconButton>)}
      </div>
      <span className="rule" />
      <Action id="split" icon={<SquareSplitHorizontal size={15} />} />
      <Action id="trim-start" icon={<ArrowLeftToLine size={15} />} />
      <Action id="trim-end" icon={<ArrowRightToLine size={15} />} />
      <IconButton label="Delete" keys={keysOf('delete')} disabled={!s.any} onClick={() => run('delete')}><Trash2 size={15} /></IconButton>
      <span className="rule" />
      <Action id="closer" icon={<ScanSearch size={15} />} label="Zoom in on a part of the picture" />
      <Action id="marker" icon={<Bookmark size={15} />} />
      <Action id="voice" icon={<Mic size={15} />} label="Record a voice-over" />
      <span className="grow" />
      <IconButton label={s.magnet ? 'Magnet is on: the main track closes gaps by itself' : 'Magnet is off: clips stay where you put them'} keys={keysOf('magnet')} on={s.magnet} onClick={() => run('magnet')}><Magnet size={15} /></IconButton>
      <IconButton label={s.link ? 'Titles and sounds follow their clip' : 'Titles and sounds stay where they are'} keys={keysOf('link')} on={s.link} onClick={() => run('link')}><Link2 size={15} /></IconButton>
      <IconButton label="Snapping" keys={keysOf('snap')} on={s.snap} onClick={() => run('snap')}><AlignSnap /></IconButton>
      <IconButton label="Skim: look around by moving the pointer" keys={keysOf('skim')} on={s.skim} onClick={() => run('skim')}><ScanLine size={15} style={{ transform: 'rotate(90deg)' }} /></IconButton>
      <span className="rule" />
      <IconButton label="Track height" onClick={(e) => openMenu(anchorOf(e.currentTarget), [
        { label: 'Small tracks', checked: s.rows === 's', run: () => store.set({ rows: 's' }) },
        { label: 'Medium tracks', checked: s.rows === 'm', run: () => store.set({ rows: 'm' }) },
        { label: 'Large tracks', checked: s.rows === 'l', run: () => store.set({ rows: 'l' }) },
      ])}><Rows3 size={15} /></IconButton>
      <IconButton label="Zoom out" keys={keysOf('zoom-out')} onClick={() => run('zoom-out')}><ZoomOut size={15} /></IconButton>
      <ZoomSlider />
      <IconButton label="Zoom in" keys={keysOf('zoom-in')} onClick={() => run('zoom-in')}><ZoomIn size={15} /></IconButton>
      <IconButton label="Fit everything" keys={keysOf('zoom-fit')} onClick={zoomToFit}><Maximize2 size={14} /></IconButton>
    </div>
  );
}

const AlignSnap = () => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 3v18M3 8h5v8H3M21 8h-5v8h5" /></svg>
);

function ZoomSlider() {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const show = () => {
      const lo = Math.log(minZoom());
      const hi = Math.log(maxZoom());
      const v = ((Math.log(store.get().zoom) - lo) / (hi - lo)) * 100;
      if (!input.current) return;
      input.current.value = String(v);
      input.current.style.setProperty('--to', `${Math.min(100, Math.max(0, v))}%`);
    };
    show();
    return store.subscribe(show);
  }, []);
  return (
    <input ref={input} type="range" className={cx('range', 'zoom')} aria-label="Timeline zoom" min={0} max={100} step={0.5} defaultValue={50}
      onChange={(e) => { const lo = Math.log(minZoom()); const hi = Math.log(maxZoom()); zoomTo(Math.exp(lo + ((hi - lo) * Number(e.target.value)) / 100)); }} />
  );
}
