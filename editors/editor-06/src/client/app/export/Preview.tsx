import { useMemo, useState } from 'react';
import { projectDuration } from '@shared/timing';
import { playhead } from '../../edit/actions';
import { useProject } from '../../state/hooks';
import { tellingTime } from '../frames';
import { Still } from '../Still';
import type { Range } from './checks';
import css from './Export.module.css';

const BOX = { width: 280, height: 190 };

/** The picture under the playhead, or the nearest one of the part that is exported. From the start, which is often black, a little later. */
export function Preview({ range }: { range: Range | undefined }) {
  const p = useProject()!, end = projectDuration(p), [now] = useState(() => playhead() || tellingTime(end));
  const time = useMemo(() => { const [a, b] = range ? [range.start, range.end] : [0, end]; return Math.min(Math.max(now, a), Math.max(a, b - 1 / p.fps)); }, [now, range, end, p.fps]);
  const scale = Math.min(BOX.width / p.width, BOX.height / p.height);
  return <div className={css.preview}><Still project={p} time={time} width={Math.round(p.width * scale)} height={Math.round(p.height * scale)} label="Frame of the finished video" /></div>;
}
