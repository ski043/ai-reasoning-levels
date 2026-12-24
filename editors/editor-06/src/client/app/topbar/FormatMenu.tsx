import { useEffect, useMemo, useState } from 'react';
import { projectDuration } from '@shared/timing';
import { runCommand } from '../../edit/commands';
import { FIT_MODES, fitClips, fitMode, FORMATS, isEmptyProject, reframe, setProjectSize, type ReframeMode } from '../../edit/ops';
import { playhead } from '../../edit/actions';
import { useProject } from '../../state/hooks';
import { commit, getMedia, useEditor } from '../../state/store';
import { Button, cx, Popover, Segmented, stored } from '../../ui';
import { tellingTime } from '../frames';
import { interfaceScale } from '../settings/scale';
import { Still } from '../Still';
import { aspectName, NAMES, sizeText } from '../words';
import css from './FormatMenu.module.css';

/** What people chose last also holds for the next change. */
const reframeMode = stored<ReframeMode>('reframe', 'fill');

export function changeFormat(width: number, height: number, mode = reframeMode.get()): void {
  commit(`Change size to ${aspectName(width, height)}`, (p, ctx) => (isEmptyProject(p) ? setProjectSize(p, width, height, ctx.media) : reframe(p, width, height, ctx.media, mode)));
}

/** Changes the size of the video. Small frames show how the present picture would look in each. */
export function FormatMenu() {
  const width = useEditor((s) => s.project!.width), height = useEditor((s) => s.project!.height);
  return (
    <Popover
      title={NAMES.size}
      heading
      width={Math.round(348 * interfaceScale.use())}
      align="end"
      trigger={
        <Button variant="quiet" className={css.trigger} aria-label={`${NAMES.size}: ${sizeText(width, height)}`}>
          <span className={css.now}><Shape width={width} height={height} box={16} />{aspectName(width, height)}<span className={css.size}>{sizeText(width, height)}</span></span>
        </Button>
      }
    >
      {(close) => <Formats close={close} />}
    </Popover>
  );
}

function Shape({ width, height, box }: { width: number; height: number; box: number }) {
  const scale = (box - 2) / Math.max(width, height);
  return <span className={css.shapeBox} style={{ width: box, height: box }} aria-hidden><span className={css.shape} style={{ width: Math.max(5, width * scale), height: Math.max(5, height * scale) }} /></span>;
}

const BOX = 68;

function Formats({ close }: { close(): void }) {
  const width = useEditor((s) => s.project!.width), height = useEditor((s) => s.project!.height), empty = useEditor((s) => isEmptyProject(s.project!));
  // As long as every clip has the shape of the video there is nothing to see of it; then it is a choice for the next size.
  const now = useEditor((s) => fitMode(s.project!, getMedia)), last = reframeMode.use(), mode = now === 'mixed' ? last : now ?? last;
  const change = (m: ReframeMode) => {
    reframeMode.set(m);
    if (now) commit(`Fit clips: ${FIT_MODES.find((o) => o.value === m)!.label.toLowerCase()}`, (p, ctx) => fitClips(p, m, ctx.media));
  };
  return (
    <div className={css.panel}>
      <div className={css.grid}>
        {FORMATS.map((f) => {
          const on = f.width === width && f.height === height, scale = BOX / Math.max(f.width, f.height);
          return (
            <button key={f.id} type="button" className={cx(css.format, on && css.on)} aria-pressed={on} aria-label={`${f.label}, ${f.hint}`} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!on) changeFormat(f.width, f.height, mode); }}>
              <span className={css.stage}>{empty ? <span className={css.blank} style={{ width: f.width * scale, height: f.height * scale }} /> : <LiveFrame width={Math.round(f.width * scale)} height={Math.round(f.height * scale)} mode={mode} format={f} />}</span>
              <span className={css.label}>{f.label.split(',')[0].replace('YouTube ', '')}</span>
              <span className={css.hint}>{f.hint.split(',')[0]}</span>
            </button>
          );
        })}
      </div>
      {!empty && (
        <div className={css.mode}>
          <Segmented label="How clips fit" value={now === 'mixed' ? null : mode} options={FIT_MODES} onChange={change} wide />
          <p className={css.help}>{now === 'mixed' ? 'The clips differ in how they fill the picture. Choose one way for all of them.' : FIT_MODES.find((o) => o.value === mode)!.help} Titles, logos and shapes keep their distance to the edges.</p>
        </div>
      )}
      <Button variant="quiet" size="s" className={css.more} onClick={() => { close(); runCommand('project-settings'); }}>Other sizes and frame rate</Button>
    </div>
  );
}

/** The present project in another format. Follows the playhead while the menu is open, but not every frame of playback. The very start is often still black, so a little later is shown instead. */
function LiveFrame({ width, height, mode, format }: { width: number; height: number; mode: ReframeMode; format: { width: number; height: number } }) {
  const p = useProject()!, [time, setTime] = useState(playhead), shown = time || tellingTime(projectDuration(p));
  const project = useMemo(() => (format.width === p.width && format.height === p.height ? p : reframe(p, format.width, format.height, getMedia, mode)), [p, format, mode]);
  useEffect(() => { const timer = setInterval(() => setTime(playhead()), 250); return () => clearInterval(timer); }, []);
  return <Still project={project} time={shown} width={width} height={height} className={css.live} />;
}
