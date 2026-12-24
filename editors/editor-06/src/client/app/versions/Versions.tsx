import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';
import { projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import { playhead } from '../../edit/actions';
import { normaliseProject } from '../../edit/ops';
import { api, messageOf, type ProjectVersion } from '../../state/api';
import { useProject } from '../../state/hooks';
import { flushSave } from '../../state/save';
import { getProject, replaceProject, undo, useEditor } from '../../state/store';
import { Button, Checkbox, cx, Dialog, EmptyState, formatDuration, Skeleton, Spinner, toast } from '../../ui';
import type { DialogPartProps } from '../dialog-state';
import { tellingTime } from '../frames';
import { keepTrying } from '../keep-trying';
import { startProjectWith } from '../route';
import { Still } from '../Still';
import { clockTime, dayName, plural } from '../words';
import { goneFiles, leftOut, withFilesBack } from './gone';
import { byDay, contentOf, difference, lastOfMinutes } from './history';
import { MiniTimeline } from './MiniTimeline';
import css from './Versions.module.css';

const timeOf = (v: ProjectVersion) => { const day = dayName(v.savedAt); return day === 'Today' ? clockTime(v.savedAt) : `${day}, ${clockTime(v.savedAt)}`; };

/** The message goes as soon as Undo would mean something else. */
function sayItIsBack(title: string, detail: string | undefined): void {
  const step = () => { const s = useEditor.getState(); return s.history[s.historyIndex]; }, mine = step(), id = 'version-back';
  toast({ id, title, detail, duration: detail ? 15_000 : undefined, action: { label: 'Undo', onClick: undo } });
  const stop = useEditor.subscribe(() => { if (step() !== mine) { stop(); toast.dismiss(id); } });
}

/** Earlier states of the open project, to look at and to go back to. */
export function Versions({ open, onClose }: DialogPartProps) {
  const now = useProject(), [id] = useState(() => getProject()?.id);
  const [list, setList] = useState<ProjectVersion[] | null>(null), [error, setError] = useState<string | null>(null), [every, setEvery] = useState(false), [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState<string | null>(null), old = useVersion(id, chosen);
  useEffect(() => {
    if (!id) return;
    // What was just done is a version too, if the server can be reached.
    const load = () => flushSave().catch(() => {}).then(() => api.projectVersions(id));
    return keepTrying(load, (all) => { setList(all); setError(null); setChosen((all[1] ?? all[0])?.version ?? null); }, setError);
  }, [id]);
  const shown = useMemo(() => (every ? list : list && lastOfMinutes(list)) ?? [], [list, every]);
  // With "only the last of each minute" the chosen one may have left the list; its successor stands for it.
  const at = Math.max(0, shown.findLastIndex((v) => v.version >= (chosen ?? 0))), pick = shown[at], newest = list?.[0]?.version;
  useEffect(() => { if (pick && pick.version !== chosen) setChosen(pick.version); }, [pick, chosen]);

  /** Runs one of the two buttons. What goes wrong is said next to them, and the versions stay in sight. */
  const attempt = async (what: () => Promise<void>) => {
    setBusy(true);
    setFailed(null);
    try { await what(); onClose(); } catch (e) { setFailed(messageOf(e)); setBusy(false); }
  };
  const restore = (from: Project, v: ProjectVersion) => attempt(async () => {
    const { project, left } = await withFilesBack(from), present = getProject();
    if (!present || present.id !== id) return;
    replaceProject({ ...project, id: present.id, version: present.version, name: present.name }, `Restore version from ${timeOf(v)}`);
    sayItIsBack(`The version from ${timeOf(v)} is back`, left ? leftOut(left) : undefined);
  });
  const openCopy = (from: Project, v: ProjectVersion) => attempt(async () => {
    const { project, left } = await withFilesBack(from), { id: _, version: _v, ...content } = project;
    await startProjectWith({ ...content, name: `${content.name || 'Untitled'}, ${timeOf(v)}`.slice(0, 200) });
    if (left) toast({ title: 'The copy is open', detail: leftOut(left), duration: 15_000 });
  });
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: shown.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = shown[Math.max(0, Math.min(shown.length - 1, to))];
    setChosen(next.version);
    e.currentTarget.querySelector(`[data-version="${next.version}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onClose}
      title="Version history"
      size="l"
      bare
      footerStart={failed ? <p className={css.failed} role="alert">{failed}</p> : !!list && list.length > 1 && <Checkbox checked={every} onChange={setEvery}>Show every saved version</Checkbox>}
      footer={<><Button size="l" disabled={!old.project || busy} onClick={() => { if (old.project && pick) void openCopy(old.project, pick); }}>Open as a copy</Button><Button size="l" variant="primary" disabled={!old.project || pick?.version === newest} busy={busy} onClick={() => { if (old.project && pick) void restore(old.project, pick); }}>Go back to this version</Button></>}
    >
      <div className={css.body}>
        {error ? <EmptyState className={css.whole} tone="error" title="The versions could not be loaded" detail={error} /> : (
          <>
            <div className={css.list} role="listbox" aria-label="Versions" tabIndex={0} aria-activedescendant={pick && `version-${pick.version}`} onKeyDown={onKeyDown}>
              {!list && [0, 1, 2, 3].map((i) => <Skeleton key={i} height={32} className={css.waiting} />)}
              {byDay(shown).map((day) => (
                <div key={day.name} role="group" aria-label={day.name}>
                  <div className={css.day} aria-hidden>{day.name}</div>
                  {day.versions.map((v) => (
                    <div key={v.version} id={`version-${v.version}`} data-version={v.version} role="option" aria-selected={v === pick} className={cx(css.entry, v === pick && css.on)} onClick={() => setChosen(v.version)}>
                      <span className={css.when}>{clockTime(v.savedAt)}{v.version === newest && <span className={css.now}>, now</span>}</span>
                      <span className={css.what}>{v.clips || v.duration ? `${plural(v.clips, 'clip')}, ${formatDuration(v.duration)}` : 'Empty'}</span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <div className={css.look}>{id && pick && now && <Look key={id} project={old.project} error={old.error} now={now} isNow={pick.version === newest} />}</div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/** Loads one version. While the next one is on its way the last one stays. */
function useVersion(id: string | undefined, version: number | null): { project: Project | null; error: string | null } {
  const [state, setState] = useState<{ version: number; project: Project | null; error: string | null } | null>(null);
  useEffect(() => {
    if (!id || version === null) return;
    return keepTrying(() => api.projectVersion(id, version), (p) => setState({ version, project: normaliseProject(p), error: null }), (error) => setState({ version, project: null, error }));
  }, [id, version]);
  return state?.version === version && state ? state : { project: null, error: null };
}

interface LookProps { project: Project | null; error: string | null; now: Project; isNow: boolean }

function Look({ project: p, error, now, isNow }: LookProps) {
  const [time, setTime] = useState(() => playhead() || tellingTime(projectDuration(now))), box = useRef<HTMLDivElement>(null), size = useSize(box);
  const [last, setLast] = useState<Project | null>(p);
  if (p && p !== last) setLast(p);
  const shown = p ?? last, length = shown ? projectDuration(shown) : 0, moment = Math.min(time, Math.max(0, length - 1 / (shown?.fps ?? 30)));
  const scale = shown && size ? Math.min(size.width / shown.width, size.height / shown.height) : 0;
  if (error) return <EmptyState tone="error" title="This version could not be loaded" detail={error} />;
  const gone = p ? goneFiles(p) : 0;
  return (
    <>
      <div ref={box} className={css.picture}>
        {!length && shown && <span>This version is empty</span>}
        {!shown && <Spinner />}
        {shown && length > 0 && scale > 0 && <Still project={shown} time={moment} width={Math.round(shown.width * scale)} height={Math.round(shown.height * scale)} label={`The video at ${formatDuration(moment)} in this version`} />}
      </div>
      {shown && length > 0 && <MiniTimeline project={shown} time={moment} onChange={setTime} />}
      {shown && (
        <dl className={css.facts}>
          <dt>Name</dt><dd>{shown.name || 'Untitled'}</dd>
          <dt>Length</dt><dd>{formatDuration(length)}</dd>
          <dt>In it</dt><dd>{contentOf(shown)}</dd>
          {!isNow && <><dt>Compared with now</dt><dd>{difference(now, shown)}</dd></>}
        </dl>
      )}
      {gone > 0 && <p className={css.gone}>{plural(gone, 'file')} of this version {gone === 1 ? 'is' : 'are'} no longer in your library. What was deleted in the last 24 hours can still come back; the rest is left out, and everything else keeps its time.</p>}
    </>
  );
}

function useSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } | null {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const watch = new ResizeObserver(([e]) => setSize({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }));
    watch.observe(ref.current);
    return () => watch.disconnect();
  }, [ref]);
  return size;
}
