import { Crop, Ellipsis, Grid3x3, Pause, Play, Repeat, SkipBack, SkipForward, StepBack, StepForward } from 'lucide-react';
import { useMemo } from 'react';
import { projectFrames } from '@shared/timing';
import { useCommand } from '../edit/commands';
import { player, type PlayerState } from '../engine/player';
import { usePlayer, useProject } from '../state/hooks';
import { formatTimecode, IconButton, Menu, TimecodeField, type LiveFrame } from '../ui';
import { CompareButton } from './CompareButton';
import { guideItems, GuidesButton } from './GuidesButton';
import { SnapshotButton, snapshotItems } from './SnapshotButton';
import { commandItem } from './menu';
import { zoomLabel } from './words';
import { useViewer, zoomTo, zoomValue } from './view';
import { VolumeControl } from './VolumeControl';
import css from './Transport.module.css';

const LIVE: LiveFrame = { read: () => player.state.frame, subscribe: (fn) => player.subscribe(fn) };

/** The row below the picture: where the playhead is, moving it, and how the picture is shown. */
export function Transport({ full }: { full?: boolean }) {
  return (
    <div className={css.bar} data-bar role="group" aria-label="Playback">
      <div className={css.row}>
        <Position />
        <Moves />
        <div className={css.end}>
          {!full && <Tools />}
          <VolumeControl />
          <FullScreenButton />
        </div>
      </div>
    </div>
  );
}

function Position() {
  const project = useProject(), total = project ? projectFrames(project) : 0, fps = project?.fps ?? 30;
  const loop = useCommand('loop'), text = formatTimecode(total, fps), short = text.replace(/^00:/, '');
  return (
    <div className={css.position}>
      <TimecodeField label="Position of the playhead" frame={0} live={LIVE} fps={fps} max={total} onCommit={(f) => player.seek(Math.max(0, f))} />
      <span className={css.total} title="Length of the video"><span className={css.spoken}>Length </span>{short}</span>
      <IconButton icon={Repeat} label={loop.title} shortcut={loop.keys} pressed={loop.checked} onClick={loop.run} />
    </div>
  );
}

function CommandButton({ id, icon, className }: { id: string; icon: typeof Play; className?: string }) {
  const c = useCommand(id);
  return <IconButton icon={icon} label={c.title} shortcut={c.keys} disabled={!c.enabled} onClick={c.run} className={className} />;
}

function Moves() {
  const play = useCommand('play'), playing = usePlayer((s) => s.playing);
  return (
    <div className={css.moves}>
      <CommandButton id="previous-cut" icon={SkipBack} />
      <CommandButton id="frame-back" icon={StepBack} />
      <IconButton icon={playing ? Pause : Play} filled size="l" iconSize={18} label={play.title} shortcut={play.keys} disabled={!play.enabled} onClick={play.run} className={css.play} />
      <CommandButton id="frame-forward" icon={StepForward} />
      <CommandButton id="next-cut" icon={SkipForward} />
    </div>
  );
}

function Tools() {
  const project = useProject();
  return (
    <>
      <span className={css.wide}>
        <CropButton />
        <CompareButton />
        <GuidesButton />
        <SnapshotButton />
      </span>
      <ViewMenu />
      <span className={css.narrow}>
        <Menu align="end" side="top" trigger={<IconButton icon={Ellipsis} label="More" />} items={() => [commandItem('crop'), { kind: 'sub', label: 'Guides', icon: Grid3x3, items: project ? guideItems(project) : [] }, 'separator', ...snapshotItems()]} />
      </span>
    </>
  );
}

function CropButton() {
  useViewer((s) => s.mode.type);
  const c = useCommand('crop');
  return <IconButton icon={Crop} label={c.title} shortcut={c.keys} pressed={c.checked} disabled={!c.enabled} onClick={c.run} />;
}

const QUALITY: { value: PlayerState['quality']; label: string }[] = [
  { value: 'auto', label: 'Automatic' }, { value: 'full', label: 'Full' }, { value: 'half', label: 'Half' }, { value: 'quarter', label: 'Quarter' },
];
const ZOOMS = [0.5, 1, 2];

function ViewMenu() {
  const zoom = useViewer((s) => s.zoom), label = zoom === 'fit' ? 'Fit' : zoomLabel(zoom);
  const quality = usePlayer((s) => s.quality);
  const zooms = useMemo(() => [
    { value: 'fit', label: 'Fit' }, ...(zoom === 'fit' || ZOOMS.includes(zoom) ? ZOOMS : [...ZOOMS, zoom].sort((a, b) => a - b)).map((z) => ({ value: String(z), label: zoomLabel(z) })),
  ], [zoom]);
  return (
    <Menu
      align="end" side="top"
      trigger={<button type="button" className={css.view} aria-label={`Size and quality of the picture: ${label}`} title={`Size and quality of the picture (now ${zoomLabel(zoomValue())})`} onMouseDown={(e) => e.preventDefault()}>{label}</button>}
      items={[
        { kind: 'heading', label: 'Size in the viewer' },
        { kind: 'radio', label: 'Size', value: String(zoom), options: zooms, onChange: (v) => zoomTo(v === 'fit' ? 'fit' : Number(v)) },
        'separator',
        { kind: 'heading', label: 'Preview quality while playing' },
        { kind: 'radio', label: 'Quality', value: quality, options: QUALITY, onChange: (v) => player.set({ quality: v as PlayerState['quality'] }) },
      ]}
    />
  );
}

function FullScreenButton() {
  useViewer((s) => s.full);
  const c = useCommand('full-screen');
  return c.icon ? <IconButton icon={c.icon} label={c.title} shortcut={c.keys} onClick={c.run} /> : null;
}
