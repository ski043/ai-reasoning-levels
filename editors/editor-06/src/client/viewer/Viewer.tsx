// The picture, and taking hold of everything in it.
import { useEffect, useRef, useState } from 'react';
import { isEmptyProject } from '../edit/ops';
import { player } from '../engine/player';
import { usePlayer, useProject } from '../state/hooks';
import { TwoUp } from '../timeline/TwoUp';
import { cx, Meter } from '../ui';
import { installViewerCommands } from './commands';
import { startCrop } from './crop';
import { watchFullScreen, watchIdle } from './fullscreen';
import { Invitation } from './Invitation';
import { CropBar, PickBar } from './ModeBars';
import { endPick, startPick, type PickRequest } from './pick';
import { SeekBar } from './SeekBar';
import { Stage } from './Stage';
import { Speed, Status } from './Status';
import { finishText, startText } from './text';
import { TextBar } from './TextBar';
import { Transport } from './Transport';
import { SELECT, setViewer, useViewer } from './view';
import css from './Viewer.module.css';

/** What other parts of the editor can ask for. */
function listen(): () => void {
  const off = new AbortController(), on = <T,>(name: string, run: (detail: T | null) => void) => window.addEventListener(`rushes:${name}`, (e) => run((e as CustomEvent<T>).detail ?? null), { signal: off.signal });
  on<{ id: string | null }>('edit-mask', (d) => { finishText(); setViewer({ maskOf: d?.id ?? null }); });
  on<PickRequest>('pick-colour', (d) => { finishText(); if (d) startPick(d); else endPick(); });
  on<{ id: string }>('edit-text', (d) => { if (d) startText(d.id); });
  on<{ id: string }>('crop', (d) => { if (d) startCrop(d.id); });
  return () => off.abort();
}

export function Viewer() {
  const root = useRef<HTMLDivElement>(null), full = useViewer((s) => s.full), mode = useViewer((s) => s.mode), project = useProject(), playing = usePlayer((s) => s.playing);
  useEffect(() => {
    const stops = [installViewerCommands(), listen(), watchFullScreen()];
    return () => { stops.forEach((stop) => stop()); finishText(); setViewer({ mode: SELECT, maskOf: null, dragging: false }); };
  }, []);
  const [idle, setIdle] = useState(false);
  useEffect(() => (full && root.current ? watchIdle(root.current, setIdle) : setIdle(false)), [full]);
  const empty = !project || isEmptyProject(project);
  return (
    <div ref={root} className={cx(css.viewer, full && css.full, full && idle && css.idle)}>
      <div className={css.top}>
        <div className={cx(css.stage, empty && css.empty)}>
          <Stage />
          <TwoUp />
          <Status />
          <Speed />
          <Invitation />
          <TextBar />
        </div>
        {!full && <Meter className={css.meter} label="Level of the sound" read={() => player.levels()} active={playing} />}
      </div>
      {full ? <div className={css.controls} data-bar><SeekBar /><Transport full /></div> : mode.type === 'crop' ? <CropBar mode={mode} /> : mode.type === 'pick' ? <PickBar /> : <Transport />}
    </div>
  );
}
