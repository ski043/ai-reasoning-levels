import { useEffect, useRef, useState } from 'react';
import { GalleryThumbnails, Grid3x3, Maximize, Pause, Play, Repeat, SkipBack, SkipForward, StepBack, StepForward, Volume1, Volume2, VolumeX } from 'lucide-react';
import { formatTimecode, parseTimecode } from '../../../shared/timeline/time.ts';
import { player, sourceProject } from '../engine/index.ts';
import { useStore } from '../lib/store.ts';
import { goTo } from '../state/actions.ts';
import { keysOf, run } from '../state/commands.ts';
import { store, useEditorShallow } from '../state/editor.ts';
import { anchorOf, openMenu } from '../ui/float.tsx';
import { IconButton, Spinner } from '../ui/kit.tsx';
import { useScenes } from './Cameras.tsx';

export function Transport({ fullscreen }: { fullscreen: () => void }) {
  const t = useStore(player.state, (s) => s);
  const s = useEditorShallow((x) => ({ loop: x.loop, guides: x.guides, zoom: x.viewerZoom, cameras: x.cameras }));
  const scenes = useScenes();
  return (
    <div className="transport">
      <div className="side-l"><Timecode /></div>
      <div className="buttons">
        <IconButton label="To the previous cut" keys={keysOf('previous')} onClick={() => run('previous')}><SkipBack size={15} /></IconButton>
        <IconButton label="One frame back" keys={keysOf('back')} onClick={() => run('back')}><StepBack size={15} /></IconButton>
        <button type="button" className="play" aria-label={t.playing ? 'Pause' : 'Play'} data-tip={t.playing ? 'Pause' : 'Play'} data-keys={keysOf('play')} onClick={() => player.toggle()}>
          {t.waiting ? <Spinner /> : t.playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          {t.playing && Math.abs(t.rate) !== 1 && <em>{t.rate}×</em>}
          {t.playing && t.rate === -1 && <em>−1×</em>}
        </button>
        <IconButton label="One frame forward" keys={keysOf('forward')} onClick={() => run('forward')}><StepForward size={15} /></IconButton>
        <IconButton label="To the next cut" keys={keysOf('next')} onClick={() => run('next')}><SkipForward size={15} /></IconButton>
      </div>
      <div className="side-r">
        <IconButton label="Loop" keys={keysOf('loop')} on={s.loop} onClick={() => run('loop')}><Repeat size={15} /></IconButton>
        <Meter />
        <span className="vol">
          <IconButton label={t.muted ? 'Sound on' : 'Mute the preview'} keys={keysOf('mute-preview')} onClick={() => run('mute-preview')}>{t.muted || t.volume === 0 ? <VolumeX size={15} /> : t.volume < 0.5 ? <Volume1 size={15} /> : <Volume2 size={15} />}</IconButton>
          <input type="range" className="range" aria-label="Volume of the preview" min={0} max={1} step={0.01} value={t.muted ? 0 : t.volume} style={{ '--to': `${(t.muted ? 0 : t.volume) * 100}%` } as React.CSSProperties} onChange={(e) => player.setVolume(Number(e.target.value))} />
        </span>
        {scenes && <IconButton label="All cameras of the scene" keys={keysOf('cameras')} on={s.cameras} onClick={() => run('cameras')}><GalleryThumbnails size={15} /></IconButton>}
        <IconButton label="Safe areas and grid" keys={keysOf('guides')} on={s.guides} onClick={() => run('guides')}><Grid3x3 size={15} /></IconButton>
        <button type="button" className="zoomlevel" aria-label="Size and quality of the preview" data-tip="Size and quality of the preview" onClick={(e) => openMenu(anchorOf(e.currentTarget), [
          { title: 'Size' },
          ...([['fit', 'Fit'], [0.5, '50 %'], [1, '100 %'], [2, '200 %']] as const).map(([v, label]) => ({ label, checked: s.zoom === v, run: () => store.set({ viewerZoom: v }) })),
          { title: 'Quality while playing' },
          { label: 'Automatic', checked: t.quality === 'auto', run: () => player.setQuality('auto') },
          { label: 'Best', checked: t.quality === 'best', run: () => player.setQuality('best') },
          { label: 'Fast', checked: t.quality === 'fast', run: () => player.setQuality('fast') },
        ], 'end')}>{s.zoom === 'fit' ? 'Fit' : `${s.zoom * 100} %`}</button>
        <IconButton label="Full screen" keys={keysOf('fullscreen')} onClick={fullscreen}><Maximize size={15} /></IconButton>
      </div>
    </div>
  );
}

function Timecode() {
  const { fps } = useEditorShallow((s) => { const m = s.source && s.media.get(s.source.id); return { fps: m ? sourceProject(m).fps : s.doc.fps, doc: s.doc }; });
  const out = useRef<HTMLButtonElement>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (editing) return;
    const show = () => { if (out.current) out.current.textContent = formatTimecode(player.glance.value ?? player.playhead.value, fps); };
    show();
    const stop = [player.playhead.listen(show), player.glance.listen(show)];
    return () => stop.forEach((f) => f());
  }, [fps, editing]);
  return (
    <div className="timecode mono">
      {editing ? (
        <input className="field mono" aria-label="Go to time" autoFocus defaultValue={formatTimecode(player.playhead.value, fps)} onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') setEditing(false);
            if (e.key !== 'Enter') return;
            const text = e.currentTarget.value.trim();
            const by = /^[+-]\d+(\.\d+)?$/.test(text) ? player.playhead.value + Number(text) : null;
            const time = by ?? parseTimecode(text, fps);
            if (time !== null) { if (store.get().source) player.seek(time + 1e-4); else goTo(Math.min(player.duration, Math.max(0, time))); }
            setEditing(false);
          }}
          onBlur={() => setEditing(false)} />
      ) : <button ref={out} type="button" aria-label="Current time. Click to type a time." data-tip="Click to type a time. +5 goes five seconds ahead." onClick={() => setEditing(true)} />}
      <span>{formatTimecode(player.duration, fps)}</span>
    </div>
  );
}

/** Loudness of what is heard right now, for the left and the right side. */
function Meter() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = useStore(player.state, (s) => s.playing);
  useEffect(() => {
    const el = canvas.current!;
    const ratio = window.devicePixelRatio || 1;
    const W = 74;
    const H = 11;
    el.width = W * ratio;
    el.height = H * ratio;
    const g = el.getContext('2d')!;
    g.scale(ratio, ratio);
    const held = [0, 0];
    const bar = [0, 0];
    let clip = 0;
    let request = 0;
    const at = (v: number) => (v <= 0.001 ? 0 : Math.max(0, 1 + (20 * Math.log10(v)) / 54)) * W;
    const draw = () => {
      const now = playing ? player.levels() : { l: 0, r: 0 };
      g.clearRect(0, 0, W, H);
      [now.l, now.r].forEach((v, i) => {
        const x = Math.min(W, at(v));
        bar[i] = Math.max(x, bar[i] - 1.6);
        held[i] = Math.max(x, held[i] - 0.35);
        if (v >= 0.999) clip = 50;
        const y = i * 6;
        g.fillStyle = '#2a2f35';
        g.fillRect(0, y, W, 5);
        const zones: [number, string][] = [[at(0.25), '#5fcf8a'], [at(0.7), '#ffc552'], [W, '#ff7566']];
        let from = 0;
        for (const [to, color] of zones) { g.fillStyle = color; if (bar[i] > from) g.fillRect(from, y, Math.min(bar[i], to) - from, 5); from = to; }
        if (held[i] > 1) { g.fillStyle = clip > 0 ? '#ff7566' : '#ece9e2'; g.fillRect(held[i] - 1, y, 1, 5); }
      });
      clip = Math.max(0, clip - 1);
      if (playing || bar[0] > 0 || bar[1] > 0 || held[0] > 0 || held[1] > 0) request = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(request);
  }, [playing]);
  return <canvas ref={canvas} className="meter" style={{ width: 74, height: 11 }} aria-hidden="true" data-tip="Loudness of the mix" />;
}
