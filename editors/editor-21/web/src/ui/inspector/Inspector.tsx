// The right-hand panel: settings for whatever is selected, or for the whole video.

import { Trash2 } from 'lucide-react';
import { type Shape, type ShapeType, frameCount } from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { FORMATS, FRAME_RATES } from '../../../../shared/presets.ts';
import { command } from '../../commands.ts';
import { clock, timecode } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { toast } from '../../state/toasts.ts';
import { ClipInspector } from './ClipInspector.tsx';
import { Color, NumberField, Section, Select, Slider, Toggle, apply } from './controls.tsx';
import { CaptionInspector, TitleInspector } from './TextInspector.tsx';

function ShapeInspector({ id }: { id: string }) {
  const shape = useEditor((s) => s.project!.shapes?.find((x) => x.id === id));
  const fps = useEditor((s) => s.project!.fps);
  if (!shape) return null;
  const change = (label: string, fn: (s: Shape) => void) =>
    apply(
      label,
      (d) => {
        const s = d.shapes?.find((x) => x.id === id);
        if (s) fn(s);
      },
      `${label}:${id}`,
    );
  const area = shape.type === 'blur' || shape.type === 'pixelate' || shape.type === 'spotlight';
  const names: Record<ShapeType, string> = { rect: 'Box', ellipse: 'Circle', arrow: 'Arrow', line: 'Line', blur: 'Blur area', pixelate: 'Pixelate area', spotlight: 'Spotlight', progress: 'Progress bar' };
  return (
    <>
      <header className="inspector-title">
        <strong>{names[shape.type]}</strong>
        <span>
          {timecode(shape.start, fps)} – {timecode(shape.end, fps)}
        </span>
      </header>
      <div className="inspector-body">
        <Section title="Look">
          {shape.type !== 'blur' && shape.type !== 'pixelate' && <Color label="Colour" value={shape.color} onChange={(v) => change('Colour', (s) => void (s.color = v))} />}
          {(shape.type === 'rect' || shape.type === 'ellipse') && <Toggle label="Filled" checked={!!shape.filled} onChange={(v) => change('Fill', (s) => void (s.filled = v))} />}
          {!area && shape.type !== 'progress' && !shape.filled && <Slider label="Thickness" min={0.002} max={0.05} step={0.001} value={shape.stroke ?? 0.008} scale={1000} onChange={(v) => change('Thickness', (s) => void (s.stroke = v))} />}
          {shape.type === 'rect' && <Slider label="Corners" min={0} max={0.15} step={0.002} value={shape.radius ?? 0} scale={1000} onChange={(v) => change('Corners', (s) => void (s.radius = v))} />}
          {area && <Slider label="Strength" min={0.05} max={1} value={shape.strength ?? 0.6} scale={100} suffix="%" onChange={(v) => change('Strength', (s) => void (s.strength = v))} />}
          {area && <Toggle label="Oval" checked={!!shape.ellipse} onChange={(v) => change('Shape', (s) => void (s.ellipse = v))} />}
          <Slider label="Opacity" min={0.05} max={1} value={shape.opacity ?? 1} reset={1} scale={100} suffix="%" onChange={(v) => change('Opacity', (s) => void (s.opacity = v))} />
        </Section>
        <Section title="Position and size">
          <Slider label="Position X" min={0} max={1} step={0.002} value={shape.x} reset={0.5} scale={100} suffix="%" digits={1} onChange={(v) => change('Position', (s) => void (s.x = v))} />
          <Slider label="Position Y" min={0} max={1} step={0.002} value={shape.y} reset={0.5} scale={100} suffix="%" digits={1} onChange={(v) => change('Position', (s) => void (s.y = v))} />
          <Slider label="Width" min={0.01} max={1.2} step={0.002} value={shape.w} scale={100} suffix="%" onChange={(v) => change('Width', (s) => void (s.w = v))} />
          <Slider label="Height" min={0.005} max={1.2} step={0.002} value={shape.h} scale={100} suffix="%" onChange={(v) => change('Height', (s) => void (s.h = v))} />
          <Slider label="Rotation" min={-180} max={180} step={0.5} value={shape.rotation ?? 0} reset={0} suffix="°" onChange={(v) => change('Rotation', (s) => void (s.rotation = v))} />
        </Section>
        {!area && (
          <Section title="Animation">
            <Select
              label="In"
              value={shape.animIn ?? 'none'}
              options={[
                ['none', 'None'],
                ['fade', 'Fade'],
                ['pop', 'Pop'],
                ['draw', 'Draw on'],
              ]}
              onChange={(v) => change('Entrance', (s) => void (s.animIn = v === 'none' ? null : v))}
            />
            <Select
              label="Out"
              value={shape.animOut ?? 'none'}
              options={[
                ['none', 'None'],
                ['fade', 'Fade'],
                ['pop', 'Pop'],
              ]}
              onChange={(v) => change('Exit', (s) => void (s.animOut = v === 'none' ? null : v))}
            />
          </Section>
        )}
        <Section title="Timing">
          <div className="field">
            <label>Length</label>
            <NumberField label="Length" value={shape.end - shape.start} suffix="s" min={1 / fps} step={0.1} onCommit={(v) => change('Length', (s) => void (s.end = ops.tidy(s.start + ops.snapFrame(v, fps))))} />
          </div>
        </Section>
      </div>
    </>
  );
}

function chapters(): string {
  const p = useEditor.getState().project!;
  const markers = [...(p.markers ?? [])].sort((a, b) => a.t - b.t);
  const lines = markers.map((m, i) => `${clock(m.t)} ${m.label || `Part ${i + 1}`}`);
  if (markers[0] && markers[0].t > 0.5) lines.unshift('0:00 Intro');
  else if (lines[0]) lines[0] = lines[0].replace(/^\S+/, '0:00');
  return lines.join('\n');
}

function ProjectInspector() {
  const project = useEditor((s) => s.project!);
  const set = (label: string, fn: (p: typeof project) => void) => apply(label, fn, `project:${label}`);
  const format = FORMATS.find((f) => f.width === project.width && f.height === project.height)?.id ?? 'custom';
  const even = (v: number) => Math.max(16, Math.min(7680, Math.round(v / 2) * 2));
  return (
    <>
      <header className="inspector-title">
        <strong>Video settings</strong>
        <span>
          {timecode(frameCount(project) / project.fps, project.fps)} · {project.clips.length} clips
        </span>
      </header>
      <div className="inspector-body">
        <Section title="Picture">
          <Select
            label="Format"
            value={format}
            options={[...FORMATS.map((f) => [f.id, f.name] as const), ['custom', 'Custom'] as const]}
            onChange={(v) => {
              const f = FORMATS.find((x) => x.id === v);
              if (f) set('Format', (p) => void ((p.width = f.width), (p.height = f.height)));
            }}
          />
          <div className="field">
            <label>Size</label>
            <NumberField label="Width" value={project.width} digits={0} step={2} onCommit={(v) => set('Width', (p) => void (p.width = even(v)))} />
            <span>×</span>
            <NumberField label="Height" value={project.height} digits={0} step={2} onCommit={(v) => set('Height', (p) => void (p.height = even(v)))} />
          </div>
          <Select
            label="Frame rate"
            value={String(project.fps)}
            options={[...new Set([...FRAME_RATES, project.fps])].sort((a, b) => a - b).map((f) => [String(f), `${f} fps`] as const)}
            onChange={(v) => set('Frame rate', (p) => void (p.fps = Number(v)))}
          />
          <Color label="Background" value={project.background ?? '#000000'} onChange={(v) => set('Background', (p) => void (p.background = v === '#000000' ? undefined : v))} />
        </Section>
        <Section title="Sound">
          <Slider label="Master volume" min={0} max={2} value={project.masterVolume ?? 1} reset={1} scale={100} suffix="%" onChange={(v) => set('Master volume', (p) => void (p.masterVolume = v === 1 ? undefined : v))} />
        </Section>
        <Section title="Chapters" open={!!project.markers?.length}>
          {project.markers?.length ? (
            <>
              <pre className="chapters">{chapters()}</pre>
              <button className="wide" onClick={() => void navigator.clipboard.writeText(chapters()).then(() => toast('Chapters copied. Paste them into your video description.', 'success'))}>
                Copy for the description
              </button>
            </>
          ) : (
            <p className="hint">Press M to drop markers, name them, and copy them as chapters.</p>
          )}
        </Section>
        <button className="wide" onClick={command('projects').run}>
          All projects
        </button>
        <p className="hint pad">Select anything on the timeline or the picture to edit it here.</p>
      </div>
    </>
  );
}

function Many({ count }: { count: number }) {
  return (
    <>
      <header className="inspector-title">
        <strong>{count} items</strong>
        <span>Move, copy or delete them together</span>
      </header>
      <div className="inspector-body">
        <div className="row pad">
          <button className="wide" onClick={command('duplicate').run}>
            Duplicate
          </button>
          <button className="wide danger" onClick={command('delete').run}>
            <Trash2 size={14} />
            Delete
          </button>
        </div>
      </div>
    </>
  );
}

export function Inspector() {
  const selection = useEditor((s) => s.selection);
  const project = useEditor((s) => s.project!);
  const live = selection.filter((r) => ops.findItem(project, r));
  const first = live[0];
  const sameKind = first && live.every((r) => r.kind === first.kind);
  const visual = first && live.every((r) => r.kind === 'clip' || r.kind === 'overlay');
  let body;
  if (!first) body = <ProjectInspector />;
  else if (visual || (sameKind && first.kind === 'audio')) body = <ClipInspector key={first.id} refs={live} />;
  else if (live.length > 1) body = <Many count={live.length} />;
  else if (first.kind === 'title') body = <TitleInspector key={first.id} id={first.id} />;
  else if (first.kind === 'shape') body = <ShapeInspector id={first.id} />;
  else if (first.kind === 'caption') body = <CaptionInspector id={first.id} />;
  return (
    <aside className="inspector" data-testid="inspector">
      {body}
    </aside>
  );
}

