import { Copy, Download, Merge, Monitor, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { projectDuration } from '@shared/timing';
import type { Project } from '@shared/types';
import { create } from 'zustand';
import { api, messageOf } from '../state/api';
import { keepBoth, keepMine, saveCopy, takeTheirs } from '../state/save';
import { useEditor } from '../state/store';
import { Dialog, formatDuration, Spinner } from '../ui';
import { useRoute } from './route';
import { useSettled } from './use-settled';
import { difference, SAME } from './versions/history';
import { clockTime, plural, timeAgo } from './words';
import css from './Conflict.module.css';

const useAsked = create<{ open: boolean }>()(() => ({ open: false }));
/** Opens the question again after "decide later". */
export const askAboutConflict = (): void => useAsked.setState({ open: true });
useEditor.subscribe((s, before) => {
  const now = s.save.state === 'conflict';
  if (now !== (before.save.state === 'conflict')) useAsked.setState({ open: now });
});

interface Choice { icon: LucideIcon; title: string; text: string; run(): Promise<unknown> }
const TWO: Choice = { icon: Copy, title: 'Keep both as two projects', text: 'Nobody loses anything. Your version becomes a project of its own, and you go on working there.', run: saveCopy };
const THEIRS: Choice = { icon: Download, title: 'Use the other version', text: 'The project is as the others saved it. Your changes that were not saved yet are gone from it. Undo brings them back while this page stays open.', run: takeTheirs };
/** When it is known what stands against each other. */
const SAME_THINGS: Choice[] = [
  { icon: Merge, title: 'Put both together', text: 'The changes of both sides stay. Only what both changed is as you have it here; how the others had it stays in the version history.', run: keepBoth }, TWO, THEIRS,
];
const CHANGED: Choice[] = [
  TWO, { icon: Monitor, title: 'Keep my version', text: 'The project is as you see it here, for everyone. What the others changed is gone from it, but stays in the version history.', run: keepMine }, THEIRS,
];
const DELETED: Choice[] = [
  { icon: Copy, title: 'Keep my work', text: 'What you see here is saved as a new project, and you go on working there.', run: saveCopy },
  { icon: X, title: 'Let it go', text: 'The project closes. Its files stay in your library.', run: takeTheirs },
];

const descriptionOf = (deleted: boolean, both: boolean): string =>
  (deleted ? 'It is no longer on the server, but your work is still here.'
    : both ? 'Another tab or computer changed the same things as you, at the same time. How should it go on?'
      : 'Another tab or computer saved it while you had changes that were not saved yet. Which one should count?');

/** The project was changed or deleted somewhere else while there were changes here. One question, one sentence for each answer. */
export function ConflictDialog() {
  const asked = useAsked((s) => s.open), conflict = useEditor((s) => (s.save.state === 'conflict' && !s.gesture ? s.save.conflict : null));
  const editing = useRoute((s) => s.route.view !== 'projects');
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null);
  const both = useEditor((s) => !!s.save.contradictions?.length);
  const deleted = conflict === 'deleted', choices = deleted ? DELETED : both ? SAME_THINGS : CHANGED;
  const shown = asked && editing && !!conflict, isSettled = useSettled(shown), question = useRef<HTMLDivElement>(null);
  const take = async (c: Choice) => {
    if (!isSettled()) return;
    setBusy(c.title);
    setError(null);
    try { await c.run(); } catch (e) { setError(messageOf(e)); } finally { setBusy(null); }
  };
  return (
    <Dialog
      open={shown}
      onOpenChange={(open) => useAsked.setState({ open })}
      dismissable={!busy}
      initialFocus={question}
      title={deleted ? 'This project was deleted somewhere else' : 'This project was changed somewhere else'}
      description={descriptionOf(deleted, both)}
    >
      {/* Holds the focus, so no answer is chosen by a key that was meant for the text before. */}
      <div ref={question} tabIndex={-1} className={css.question}>{!deleted && <Compare />}</div>
      <div className={css.choices}>
        {choices.map((c) => (
          <button key={c.title} type="button" className={css.choice} disabled={!!busy} onClick={() => void take(c)}>
            <span className={css.icon}>{busy === c.title ? <Spinner /> : <c.icon aria-hidden />}</span>
            <span><span className={css.title}>{c.title}</span><span className={css.text}>{c.text}</span></span>
          </button>
        ))}
      </div>
      {error && <p className={css.error} role="alert">{error}</p>}
    </Dialog>
  );
}

function whatDiffers(mine: Project, theirs: Project): string {
  const rest = difference(mine, theirs), renamed = theirs.name !== mine.name && `Called “${theirs.name || 'Untitled'}”`;
  if (!renamed) return rest;
  return rest === SAME ? renamed : `${renamed}. ${rest}`;
}

const FEW = 5;
/** "Volume of “beach.mp4”, Text of “Hello” and 3 more" */
const listOf = (names: string[]): string => names.slice(0, FEW).join(', ') + (names.length > FEW ? ` and ${names.length - FEW} more` : '');

/** Both versions in a few facts. */
function Compare() {
  const id = useEditor((s) => s.project?.id), mine = useEditor((s) => s.project), at = useEditor((s) => s.history[s.historyIndex]?.at);
  const both = useEditor((s) => s.save.contradictions) ?? [];
  const [theirs, setTheirs] = useState<{ project: Project; savedAt: string | undefined } | null>(null);
  useEffect(() => {
    if (id) Promise.all([api.getProject(id), api.projectVersions(id)]).then(([project, versions]) => setTheirs({ project, savedAt: versions[0]?.savedAt }), () => { /* the question works without it */ });
  }, [id]);
  if (!mine) return null;
  const facts = (p: Project) => `${plural(p.clips.length, 'clip')}, ${formatDuration(projectDuration(p))}`;
  return (
    <dl className={css.compare}>
      <dt>Your version</dt><dd>{facts(mine)}</dd><dd>changed at {clockTime(at ?? Date.now())}</dd>
      <dt>Other version</dt><dd>{theirs && facts(theirs.project)}</dd><dd>{theirs?.savedAt && `saved ${timeAgo(theirs.savedAt)}`}</dd>
      {both.length > 0
        ? <><dt>Changed in both</dt><dd className={css.wide}>{listOf(both)}</dd></>
        : <><dt>Different there</dt><dd className={css.wide}>{theirs && whatDiffers(mine, theirs.project)}</dd></>}
    </dl>
  );
}
