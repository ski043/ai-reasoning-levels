import { Check, X } from 'lucide-react';
import { useEffect } from 'react';
import { runCommand } from '../edit/commands';
import { useCommand } from '../edit/use-command';
import { player } from '../engine/player';
import { notify, useEditor, type EditorState } from '../state/store';
import { cx, IconButton, stored } from '../ui';
import css from './FirstCut.module.css';

type StepId = 'import' | 'cut' | 'title' | 'export';
/** The keys as they are set now. */
interface KeyNames { split: string; title: string }
interface Progress { done: StepId[]; hidden: boolean }
export const firstCut = stored<Progress>('firstCut', { done: [], hidden: false });

const CUTTING = /^(Split|Trim|Cut|Delete|Keep only this part)/;
const STEPS: { id: StepId; title: string; text(k: KeyNames): string; isDone(s: EditorState): boolean; help(): void }[] = [
  { id: 'import', title: 'Bring in a video', text: () => 'Drop your files anywhere in this window, or press Import files.', isDone: (s) => s.mediaOrder.length > 0, help: () => { runCommand('import'); } },
  {
    id: 'cut', title: 'Make a cut', text: (k) => `Drag the video to the timeline, move the playhead to where it gets good and ${k.split ? `press ${k.split}` : 'click here'}.`, isDone: (s) => s.history.some((h) => CUTTING.test(h.label)),
    help: () => { if (!player.state.frame || !runCommand('split')) notify({ kind: 'info', key: 'first-cut', text: 'Put the playhead inside a clip on the timeline to split it there.' }); },
  },
  { id: 'title', title: 'Add a title', text: (k) => `${k.title ? `Press ${k.title}` : 'Click here'}, then type what it should say.`, isDone: (s) => !!s.project?.titles.length, help: () => { runCommand('add-title'); } },
  { id: 'export', title: 'Export it', text: () => 'Rushes makes an MP4 that is ready for YouTube.', isDone: (s) => Object.values(s.exports).some((j) => j.projectId === s.project?.id && j.status === 'done'), help: () => { runCommand('export'); } },
];

// Once everything is ticked off, the list has done its work and is gone the next time.
if (firstCut.get().done.length === STEPS.length) firstCut.set((p) => ({ ...p, hidden: true }));

/**
 * Four steps to a first video, below the inspector. They tick themselves off, and the list can be closed for good. While
 * something is selected the inspector needs the room, so only one line is left.
 */
export function FirstCut() {
  const { done, hidden } = firstCut.use(), reached = useEditor((s) => STEPS.filter((x) => x.isDone(s)).map((x) => x.id).join());
  const small = useEditor(({ selection: x }) => x.ids.length > 0 || !!x.transition || !!x.marker);
  useEffect(() => {
    const now = reached.split(',').filter(Boolean) as StepId[];
    if (now.some((id) => !firstCut.get().done.includes(id))) firstCut.set((p) => ({ ...p, done: [...new Set([...p.done, ...now])] }));
  }, [reached]);
  const keys: KeyNames = { split: useCommand('split').shortcut, title: useCommand('add-title').shortcut };
  if (hidden) return null;
  const next = STEPS.find((x) => !done.includes(x.id));
  return (
    <section className={css.box} aria-label="Your first video">
      <header className={css.head}>
        <h2 className={css.title}>{!next ? 'That is your first video' : small ? <><span className={css.next}>Next: </span>{next.title}</> : 'Your first video'}</h2>
        <span className={css.count}>{done.length} of {STEPS.length}</span>
        <IconButton icon={X} size="s" label="Hide this list" onClick={() => firstCut.set((p) => ({ ...p, hidden: true }))} />
      </header>
      {!small && <ol className={css.steps}>
        {STEPS.map((x, i) => {
          const ticked = done.includes(x.id), current = x === next;
          return (
            <li key={x.id}>
              <button type="button" className={cx(css.step, ticked && css.done, current && css.current)} onMouseDown={(e) => e.preventDefault()} onClick={x.help}>
                <span className={css.mark} aria-hidden>{ticked ? <Check size={12} strokeWidth={2.5} /> : i + 1}</span>
                <span><span className={css.name}>{x.title}{ticked && <span className={css.spoken}>, done</span>}</span>{current && <span className={css.text}>{x.text(keys)}</span>}</span>
              </button>
            </li>
          );
        })}
      </ol>}
    </section>
  );
}
