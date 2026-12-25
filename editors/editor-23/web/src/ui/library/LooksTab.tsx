import { Ban } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useEditor } from '../../state/store.ts';
import { settingTargets } from '../../state/ops.ts';
import { LOOKS, gradeParams, gradePixel } from '../../../../shared/color.ts';
import { sourceTime } from '../../../../shared/timeline.ts';
import type { Clip, ColorAdjust } from '../../../../shared/types.ts';
import { Slider, percent } from '../common/Slider.tsx';
import { applyLook, clipUnderPlayhead, lookTargets } from '../edit.ts';
import { sourceFrame } from '../frames.ts';
import { plural } from '../format.ts';
import { applyEverywhere } from '../inspector/actions.ts';

const W = 192, H = 108;

function placeholder(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const sky = g.createLinearGradient(0, 0, W, H);
  sky.addColorStop(0, '#4a7bd1');
  sky.addColorStop(0.5, '#e8b98a');
  sky.addColorStop(1, '#3d6b47');
  g.fillStyle = sky;
  g.fillRect(0, 0, W, H);
  g.fillStyle = '#f2d2b6';
  g.beginPath();
  g.arc(96, 48, 24, 0, 7);
  g.fill();
  g.fillStyle = '#c2533f';
  g.beginPath();
  g.arc(96, 118, 46, 0, 7);
  g.fill();
  return c;
}

/** the frame the looks are previewed on, straight from the source file */
function useFrame(): { data: ImageData | null; color: ColorAdjust | undefined } {
  const [data, setData] = useState<ImageData | null>(null);
  const target = useEditor((s) => {
    if (!s.project) return null;
    const selected = [...s.project.clips, ...(s.project.overlays ?? [])].find((c) => s.selection.includes(c.id) && s.media[c.mediaId]?.type !== 'audio');
    return selected ?? clipUnderPlayhead(s.project, s.playhead) ?? s.project.clips[0] ?? null;
  });
  const playhead = useEditor((s) => (s.playing ? -1 : Math.round(s.playhead * 2) / 2));
  const item = useEditor((s) => (target ? s.media[target.mediaId] : undefined));
  const last = useRef('');

  useEffect(() => {
    if (playhead < 0) return;
    let alive = true;
    const timer = setTimeout(async () => {
      const inside = target ? Math.max(target.in, Math.min(target.out - 0.05, sourceTime(target, useEditor.getState().playhead))) : 0;
      const key = target && item?.status === 'ready' ? `${item.id}:${inside.toFixed(1)}` : 'none';
      if (key === last.current) return;
      let source: HTMLCanvasElement;
      try {
        source = target && item?.status === 'ready' ? await sourceFrame(item, inside, 384) : placeholder();
      } catch {
        source = placeholder();
      }
      if (!alive) return;
      last.current = key;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d', { willReadFrequently: true })!;
      const k = Math.max(W / source.width, H / source.height);
      g.drawImage(source, (W - source.width * k) / 2, (H - source.height * k) / 2, source.width * k, source.height * k);
      setData(g.getImageData(0, 0, W, H));
    }, 220);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [target?.id, target?.mediaId, item?.status, playhead]);

  return { data, color: (target as Clip | null)?.color };
}

function LookThumb({ data, look, color }: { data: ImageData | null; look: string | null; color: ColorAdjust | undefined }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(color ?? null);
  useEffect(() => {
    if (!data) return;
    const ctx = ref.current!.getContext('2d')!;
    const out = new ImageData(new Uint8ClampedArray(data.data), W, H);
    const p = gradeParams(color, look ? { id: look, strength: 1 } : undefined);
    if (p) {
      const d = out.data;
      for (let i = 0; i < d.length; i += 4) {
        const [r, g, b] = gradePixel(p, d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
        d[i] = r * 255;
        d[i + 1] = g * 255;
        d[i + 2] = b * 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, [data, look, key]);
  return <canvas ref={ref} width={W} height={H} />;
}

export function LooksTab() {
  const project = useEditor((s) => s.project);
  const media = useEditor((s) => s.media);
  useEditor((s) => s.selection);
  useEditor((s) => (s.playing ? null : (s.project && clipUnderPlayhead(s.project, s.playhead)?.id) || null));
  const { data, color } = useFrame();
  const targets = lookTargets();
  const current = targets[0]?.look;
  const source = targets[0]?.id;
  const others = project && source ? settingTargets(project, media, source, 'all', ['look']).length : 0;
  const sameFile = project && source ? settingTargets(project, media, source, 'file', ['look']).length : 0;

  const pick = (id: string | null) => {
    const clips = lookTargets();
    if (!clips.length) return useEditor.getState().toast('Add a clip, or move the playhead over one, to give it a look.');
    applyLook(id ? { id, strength: current?.strength ?? 1 } : undefined, clips.map((c) => c.id));
  };

  return (
    <>
      <header className="panel-head">
        <h2>Looks</h2>
      </header>
      <div className="panel-tools stack">
        <Slider
          label="Strength"
          value={current?.strength ?? 1}
          min={0}
          max={1}
          step={0.01}
          def={1}
          disabled={!current}
          onChange={(strength) => current && applyLook({ id: current.id, strength }, lookTargets().map((c) => c.id), 'look-strength')}
          onEnd={() => useEditor.getState().endGesture()}
          {...percent}
        />
        <p className="hint">{targets.length ? `Applies to ${targets.length === 1 ? 'the clip ' + (media[targets[0].mediaId]?.name ?? '') : plural(targets.length, 'selected clip')}.` : 'No clip under the playhead.'}</p>
        {/* kept above the looks, where it is seen without scrolling */}
        {source && others > 0 && (
          <div className="looks-everywhere">
            <span>{current ? 'Use this look on' : 'Show original colours on'}</span>
            <div className="btn-row">
              <button className="btn" data-tip={plural(others, 'other clip')} onClick={() => applyEverywhere(source, 'all', ['look'], 'Look')}>
                All clips
              </button>
              <button
                className="btn"
                disabled={!sameFile}
                data-tip={sameFile ? `${plural(sameFile, 'other clip')} from the same file` : 'No other clip comes from this file'}
                onClick={() => applyEverywhere(source, 'file', ['look'], 'Look')}
              >
                All from this file
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="panel-scroll">
        <div className="preset-grid">
          <button className={`preset-card${!current && targets.length ? ' on' : ''}`} onClick={() => pick(null)}>
            <div className="preset-thumb">
              <LookThumb data={data} look={null} color={color} />
              <Ban size={16} className="none-icon" />
            </div>
            <span className="preset-name">Original</span>
          </button>
          {LOOKS.map((l) => (
            <button key={l.id} className={`preset-card${current?.id === l.id ? ' on' : ''}`} onClick={() => pick(l.id)}>
              <div className="preset-thumb">
                <LookThumb data={data} look={l.id} color={color} />
              </div>
              <span className="preset-name">{l.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
