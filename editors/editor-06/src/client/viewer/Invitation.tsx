import { FilmIcon, FolderInput } from 'lucide-react';
import { Recent } from '../app/projects/Recent';
import { addToTimeline } from '../edit/actions';
import { runCommand } from '../edit/commands';
import { isEmptyProject, setProjectSize } from '../edit/ops';
import { useFileScope } from '../library/media/scope';
import { useProject } from '../state/hooks';
import { commit } from '../state/store';
import { Button, cx } from '../ui';
import { useViewer } from './view';
import css from './Invitation.module.css';

const FORMATS = [
  { name: '16:9', use: 'YouTube', w: 16, h: 9, width: 1920, height: 1080 },
  { name: '9:16', use: 'Shorts, Reels, TikTok', w: 9, h: 16, width: 1080, height: 1920 },
  { name: '1:1', use: 'Square', w: 1, h: 1, width: 1080, height: 1080 },
  { name: '4:5', use: 'Portrait post', w: 4, h: 5, width: 1080, height: 1350 },
  { name: '21:9', use: 'Cinema', w: 21, h: 9, width: 2560, height: 1080 },
];
/** All frames cover about the same area, so none looks more important. */
const AREA = 620;

/** What the stage says while there is nothing in the video. */
export function Invitation() {
  const p = useProject(), files = useFileScope().own.filter((m) => m.type !== 'audio'), full = useViewer((s) => s.full), { h } = useViewer((s) => s.area);
  if (!p || !isEmptyProject(p) || full) return null;
  const own = p.width / p.height, some = files.length > 0;
  return (
    <div className={cx(css.invitation, h < 250 && css.tight)}>
      <h2 className={css.title}>{some ? 'Start with a clip' : 'Start with your footage'}</h2>
      <p className={css.text}>{some ? 'Drag it from the library to the timeline, or onto this place.' : 'Drop videos, photos or music here, or choose them.'}</p>
      <div className={css.buttons}>
        {some
          ? <Button variant="primary" icon={FilmIcon} onClick={() => addToTimeline(files.map((m) => m.id), { time: 0 })}>{files.length === 1 ? 'Put it on the timeline' : `Put all ${files.length} on the timeline`}</Button>
          : <Button variant="primary" icon={FolderInput} onClick={() => runCommand('import')}>Import files</Button>}
        {some && <Button onClick={() => runCommand('import')}>Import more</Button>}
      </div>
      <div className={css.formats} role="group" aria-label="Size of the video">
        {FORMATS.map((f) => {
          const k = Math.sqrt(AREA / (f.w * f.h)), on = Math.abs(own / (f.width / f.height) - 1) < 0.01;
          return (
            <button key={f.name} type="button" className={css.format} aria-pressed={on} aria-label={`${f.name}, ${f.use}`} title={f.use} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!on) commit(`Change format to ${f.name}`, (q, ctx) => setProjectSize(q, f.width, f.height, ctx.media)); }}>
              <span className={css.box}><span className={css.frame} style={{ width: Math.round(f.w * k), height: Math.round(f.h * k) }} /></span>
              <span className={css.name}>{f.name}</span>
            </button>
          );
        })}
      </div>
      {!some && <Recent small={h < 400} />}
    </div>
  );
}
