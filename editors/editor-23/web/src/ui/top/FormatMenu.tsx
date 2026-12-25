import { ChevronDown, Smartphone } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { useEditor } from '../../state/store.ts';
import { Popover } from '../common/Popover.tsx';
import { CommitInput, Segmented } from '../common/fields.tsx';
import { setCanvas } from '../edit.ts';
import { aspectName } from '../format.ts';
import { savePref } from '../prefs.ts';
import { makeVersion } from '../preview/reframe.ts';

export const FORMATS = [
  { id: 'yt1080', label: 'YouTube 1080p', width: 1920, height: 1080 },
  { id: 'yt4k', label: 'YouTube 4K', width: 3840, height: 2160 },
  { id: 'vertical', label: 'Vertical 9:16', width: 1080, height: 1920 },
  { id: 'square', label: 'Square 1:1', width: 1080, height: 1080 },
  { id: 'portrait', label: 'Portrait 4:5', width: 1080, height: 1350 },
  { id: 'yt720', label: 'HD 720p', width: 1280, height: 720 },
];
export const FRAME_RATES = [24, 25, 30, 50, 60];

export function AspectIcon({ width, height, size = 18 }: { width: number; height: number; size?: number }) {
  const k = size / Math.max(width, height);
  return (
    <span className="aspect-icon" style={{ width: size, height: size }}>
      <i style={{ width: Math.round(width * k), height: Math.round(height * k) }} />
    </span>
  );
}

/** offer a 9:16 copy of a wider video that has something in it */
function VerticalVersion({ onDone }: { onDone?(): void }) {
  const offered = useEditor((s) => {
    const p = s.project;
    return !!p && p.width / p.height > 0.6 && !!(p.clips.length || p.overlays?.length || p.titles.length);
  });
  const [busy, setBusy] = useState(false);
  if (!offered) return null;
  const make = async () => {
    setBusy(true);
    if (await makeVersion(1080, 1920)) onDone?.();
    setBusy(false);
  };
  return (
    <button type="button" className="version-button" disabled={busy} onClick={() => void make()}>
      <Smartphone size={16} />
      <span>
        <strong>Make a vertical version</strong>
        <small>A 9:16 copy for Shorts, of all of it or of a part marked with I and O.</small>
      </span>
    </button>
  );
}

export function FormatPicker({ onDone }: { onDone?(): void } = {}) {
  const width = useEditor((s) => s.project?.width ?? 1920);
  const height = useEditor((s) => s.project?.height ?? 1080);
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const choose = (w: number, h: number) => {
    // a format picked by hand is not argued with later, also when it is the current one
    savePref(`format:${useEditor.getState().project?.id}`, true);
    setCanvas(w, h);
  };
  const size = (text: string, apply: (v: number) => void) => {
    const v = Math.round(Number(text) / 2) * 2;
    if (Number.isFinite(v) && v >= 16 && v <= 7680) apply(v);
    else useEditor.getState().toast('Width and height must be between 16 and 7680 pixels.', 'error');
  };
  return (
    <div className="format-picker">
      <div className="format-list">
        {FORMATS.map((f) => (
          <button
            key={f.id}
            className={width === f.width && height === f.height ? 'on' : ''}
            onClick={() => {
              choose(f.width, f.height);
              // out of the way of what the preview may have to say about it
              onDone?.();
            }}
          >
            <AspectIcon width={f.width} height={f.height} />
            <span>{f.label}</span>
            <small>
              {f.width} × {f.height}
            </small>
          </button>
        ))}
      </div>
      <div className="format-custom">
        <span>Custom</span>
        <CommitInput label="Width in pixels" value={String(width)} onCommit={(v) => size(v, (w) => choose(w, height))} />
        <span>×</span>
        <CommitInput label="Height in pixels" value={String(height)} onCommit={(v) => size(v, (h) => choose(width, h))} />
      </div>
      <div className="format-fps">
        <span>Frame rate</span>
        <Segmented label="Frame rate" value={fps} options={FRAME_RATES.map((v) => ({ value: v, label: v }))} onChange={(v) => setCanvas(width, height, v)} />
      </div>
      <VerticalVersion onDone={onDone} />
    </div>
  );
}

export function FormatMenu() {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const project = useEditor((s) => s.project);
  const close = useCallback(() => setOpen(false), []);
  if (!project) return null;
  return (
    <>
      <button ref={button} className={`btn ghost format-button${open ? ' on' : ''}`} onClick={() => setOpen(!open)} data-tip="Picture size and frame rate">
        <AspectIcon width={project.width} height={project.height} size={15} />
        <span>{aspectName(project.width, project.height)}</span>
        <span className="dim">
          {project.width}×{project.height} · {Math.round(project.fps * 100) / 100} fps
        </span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <Popover anchor={button} onClose={close} align="center">
          <FormatPicker onDone={close} />
        </Popover>
      )}
    </>
  );
}
