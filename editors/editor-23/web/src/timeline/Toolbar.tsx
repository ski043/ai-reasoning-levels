// Editing tools, the timecode and the zoom controls above the tracks.
import { useState } from 'react';
import type { ComponentType, ReactNode } from 'react';
import {
  ArrowLeftToLine, ArrowRightToLine, BetweenHorizontalStart, CopyPlus, Flag, Focus, Magnet, Maximize, MousePointer2, Redo2, Repeat,
  Rows3, Scissors, Slice, Snowflake, Trash2, Type, Undo2, WandSparkles, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useEditor } from '../state/store.ts';
import { projectDuration } from '../../../shared/timeline.ts';
import { keyLabel } from '../shortcuts.ts';
import { openTidy } from '../ui/dialogs/TidyDialog.tsx';
import { togglePunch } from '../ui/inspector/actions.ts';
import * as cmd from './commands.ts';
import { parseTime, timecode } from './format.ts';
import { PRESETS, PRESET_NAMES, setPreset, useHeights } from './heights.ts';
import type { Preset } from './heights.ts';
import { openMenu } from './uiStore.ts';
import { timelineView } from './viewport.ts';

function Tool({ icon: Icon, label, keys, on, disabled, onClick, className = '' }: {
  icon: ComponentType<{ size?: number }>;
  label: string;
  keys?: string;
  on?: boolean;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={`btn ghost icon ${on ? 'on' : ''} ${className}`}
      data-tip={label}
      data-keys={keys}
      data-side="top"
      aria-label={label}
      aria-pressed={on === undefined ? undefined : on}
      disabled={disabled}
      // keep the keyboard on the timeline after a click
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      <Icon size={16} />
    </button>
  );
}

const Group = ({ children, className = '' }: { children: ReactNode; className?: string }) => <div className={`tl-group ${className}`}>{children}</div>;

/** current position and length; click the position to type a new one */
function Timecode() {
  const fps = useEditor((s) => s.project?.fps ?? 30);
  const playhead = useEditor((s) => s.playhead);
  const duration = useEditor((s) => (s.project ? projectDuration(s.project) : 0));
  const [text, setText] = useState<string | null>(null);
  const jump = () => {
    if (text === null) return;
    const t = parseTime(text, fps, useEditor.getState().playhead);
    if (t !== null) {
      useEditor.getState().seek(t);
      timelineView()?.reveal(t);
    } else if (text.trim()) useEditor.getState().toast('Type a time like 1:23, 01:23:12 or +5');
    setText(null);
  };
  return (
    <div className="tl-time">
      {text === null ? (
        <button type="button" className="tl-now" data-tip="Jump to a time" data-side="top" onClick={() => setText(timecode(playhead, fps))}>
          {timecode(playhead, fps)}
        </button>
      ) : (
        <input
          className="input tl-jump"
          aria-label="Jump to time"
          autoFocus
          value={text}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => setText(null)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              jump();
              e.preventDefault();
            } else if (e.key === 'Escape') setText(null);
          }}
        />
      )}
      <span className="tl-total">{timecode(duration, fps)}</span>
    </div>
  );
}

const SLIDER = 1000;

function Zoom() {
  const zoom = useEditor((s) => s.zoom);
  // the limits depend on the length of the video
  useEditor((s) => (s.project ? Math.round(projectDuration(s.project)) : 0));
  const [min, max] = timelineView()?.zoomLimits() ?? [1, 1200];
  const position = Math.round((Math.log(Math.max(min, Math.min(max, zoom)) / min) / Math.log(max / min)) * SLIDER);
  return (
    <Group className="tl-zoom">
      <Tool icon={ZoomOut} label="Zoom out" keys="−" onClick={() => cmd.zoomBy(1 / 1.4)} />
      <input
        type="range"
        aria-label="Timeline zoom"
        min={0}
        max={SLIDER}
        value={position}
        onChange={(e) => timelineView()?.setZoom(min * (max / min) ** (Number(e.target.value) / SLIDER))}
      />
      <Tool icon={ZoomIn} label="Zoom in" keys="+" onClick={() => cmd.zoomBy(1.4)} />
      <Tool icon={Maximize} label="Fit the whole video" keys={keyLabel('shift', 'Z')} onClick={cmd.zoomToFit} />
    </Group>
  );
}

/** track height presets, in a small menu under the button */
function trackHeights(button: HTMLElement) {
  const box = button.getBoundingClientRect();
  const { preset, custom } = useHeights.getState();
  const dragged = Object.keys(custom).length > 0;
  openMenu(box.left, box.bottom + 4, [
    ...(Object.keys(PRESETS) as Preset[]).map((p) => ({ label: `${PRESET_NAMES[p]} tracks`, checked: preset === p && !dragged, onSelect: () => setPreset(p) })),
    { separator: true },
    { label: 'Drag the bottom edge of a track name for any height', disabled: true },
  ]);
}

/** lit when the selected clips are punched in */
function Punch() {
  const on = useEditor((s) => {
    if (!s.project) return false;
    const picked = [...s.project.clips, ...(s.project.overlays ?? [])].filter((c) => s.selection.includes(c.id));
    return picked.length > 0 && picked.every((c) => c.punch);
  });
  const hasClips = useEditor((s) => !!s.project && (s.project.clips.length > 0 || !!s.project.overlays?.length));
  return <Tool icon={Focus} label="Punch in: show a closer crop of the clip" keys="U" on={on} disabled={!hasClips} onClick={() => togglePunch()} />;
}

export function Toolbar() {
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const undoLabel = useEditor((s) => s.past.at(-1)?.label);
  const redoLabel = useEditor((s) => s.future.at(-1)?.label);
  const selection = useEditor((s) => s.selection.length > 0);
  const transition = useEditor((s) => !!s.selectedTransition);
  const range = useEditor((s) => s.inPoint !== null && s.outPoint !== null);
  const hasClips = useEditor((s) => !!s.project && (s.project.clips.length > 0 || s.project.audio.length > 0 || s.project.titles.length > 0 || !!s.project.overlays?.length));
  const tool = useEditor((s) => s.tool);
  const snapping = useEditor((s) => s.snapping);
  const magnetic = useEditor((s) => s.magnetic);
  const loop = useEditor((s) => s.loop);
  const state = () => useEditor.getState();

  return (
    <div className="tl-toolbar" role="toolbar" aria-label="Timeline tools">
      <Group>
        <Tool icon={Undo2} label={undoLabel ? `Undo: ${undoLabel.toLowerCase()}` : 'Undo'} keys={keyLabel('mod', 'Z')} disabled={!canUndo} onClick={() => state().undo()} />
        <Tool icon={Redo2} label={redoLabel ? `Redo: ${redoLabel.toLowerCase()}` : 'Redo'} keys={keyLabel('shift', 'mod', 'Z')} disabled={!canRedo} onClick={() => state().redo()} />
      </Group>
      <Group>
        <Tool icon={MousePointer2} label="Selection tool" keys="V" on={tool === 'select'} onClick={() => cmd.toggleTool('select')} />
        <Tool icon={Slice} label="Blade tool: click to cut" keys="B" on={tool === 'blade'} onClick={() => cmd.toggleTool(tool === 'blade' ? 'select' : 'blade')} />
      </Group>
      <Group>
        <Tool icon={Scissors} label="Split at playhead" keys="S" disabled={!hasClips} onClick={() => cmd.splitAtPlayhead()} />
        <Tool icon={ArrowRightToLine} label="Trim start to playhead" keys="Q" disabled={!hasClips} onClick={() => cmd.trimToPlayhead('start')} />
        <Tool icon={ArrowLeftToLine} label="Trim end to playhead" keys="W" disabled={!hasClips} onClick={() => cmd.trimToPlayhead('end')} />
        <Tool icon={Trash2} label="Delete" keys={keyLabel('del')} disabled={!selection && !transition && !range} onClick={() => cmd.deleteSelection(true)} />
        <Punch />
      </Group>
      <Group>
        <button type="button" className="btn ghost tl-tidy" data-tip="Cut long pauses and filler words" data-side="top" onMouseDown={(e) => e.preventDefault()} onClick={openTidy}>
          <WandSparkles size={15} /> <span>Tidy up</span>
        </button>
      </Group>
      <Group className="tl-extra">
        <Tool icon={CopyPlus} label="Duplicate" keys={keyLabel('mod', 'D')} disabled={!selection} onClick={cmd.duplicateSelection} />
        <Tool icon={Snowflake} label="Freeze frame" keys={keyLabel('shift', 'F')} disabled={!hasClips} onClick={() => void cmd.freezeFrame()} />
        <Tool icon={Type} label="Add title at playhead" keys="T" onClick={() => cmd.addTitleAtPlayhead()} />
      </Group>
      <div className="tl-space" />
      <Timecode />
      <div className="tl-space" />
      <Group>
        <Tool icon={Magnet} label="Snapping" keys="N" on={snapping} onClick={cmd.toggleSnapping} />
        <Tool icon={BetweenHorizontalStart} label="Magnetic main track: close gaps and carry connected items" keys="P" on={magnetic} onClick={cmd.toggleMagnetic} />
        <Tool icon={Repeat} className="tl-extra" label="Loop playback" keys={keyLabel('shift', 'L')} on={loop} onClick={cmd.toggleLoop} />
        <Tool icon={Flag} label="Add or remove marker" keys="M" onClick={() => cmd.toggleMarker()} />
        <button type="button" className="btn ghost icon" data-tip="Track height" data-side="top" aria-label="Track height" aria-haspopup="menu" onMouseDown={(e) => e.preventDefault()} onClick={(e) => trackHeights(e.currentTarget)}>
          <Rows3 size={16} />
        </button>
      </Group>
      <Zoom />
    </div>
  );
}
