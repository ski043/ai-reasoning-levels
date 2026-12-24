import { useEffect, useMemo, useState } from 'react';
import { compileProject, frameRequests, sceneAt } from '@shared/timing';
import { usePlayer, useProject } from '../state/hooks';
import { getMedia, getProject, mediaLookup, useEditor } from '../state/store';
import { Spinner } from '../ui';
import { shownFrame } from './seen';
import { speedLabel } from './words';
import css from './Stage.module.css';

/** Ids of the files in the picture, as text, so that nothing is drawn again while they stay the same. */
function visible(): string {
  const p = getProject();
  return p ? [...new Set(frameRequests(sceneAt(compileProject(p), shownFrame(p), mediaLookup), mediaLookup).map((r) => r.mediaId))].join() : '';
}

/** Says in a corner of the stage why the picture is not there yet. It never moves anything. */
export function Status() {
  const project = useProject(), files = usePlayer(visible), buffering = usePlayer((s) => s.buffering), media = useEditor((s) => s.media);
  // Most waits are over before anybody could read about them.
  const waiting = useLate(buffering, 300);
  const text = useMemo(() => {
    const items = files.split(',').filter(Boolean).map((id) => getMedia(id)).filter((m) => m !== undefined);
    const failed = items.find((m) => m.derived.video === 'failed'), pending = items.filter((m) => m.derived.video === 'pending');
    if (failed) return { busy: false, says: `There is no preview for ${failed.name}. Try importing it again.` };
    if (pending.length) return { busy: true, says: `Preparing the preview, ${Math.round(Math.min(...pending.map((m) => m.derived.progress)) * 100)} %` };
    return waiting ? { busy: true, says: 'Loading the picture' } : null;
  }, [files, media, waiting]);
  const shown = useLate(!!text, 200) ? text : null;
  return (
    <div className={css.status} role="status" hidden={!project || !shown}>
      {shown?.busy && <Spinner size={12} />}<span>{shown?.says}</span>
    </div>
  );
}

/** Shown in the other corner while the video plays faster, slower or backwards. */
export function Speed() {
  const rate = usePlayer((s) => (s.playing ? s.rate : 1));
  return <div className={css.speed} role="status" aria-label={rate === 1 ? undefined : 'Speed'} hidden={rate === 1}>{speedLabel(rate)}</div>;
}

/** True once `on` has been true for a while. */
function useLate(on: boolean, ms: number): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!on) { setLate(false); return; }
    const t = setTimeout(() => setLate(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && late;
}
