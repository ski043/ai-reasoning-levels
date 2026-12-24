import { useEffect, useState } from 'react';
import { importTo } from '../../edit/actions';
import { getProject, notify, useEditor } from '../../state/store';
import { Button, confirm, cx, formatDuration } from '../../ui';
import { useCapture } from './capture';
import { Keeper, lookForKept, useKept, type Kept } from './keep';
import css from './Unfinished.module.css';
import { useVoice } from './voice';

const WHAT = { voice: 'Voice-over', camera: 'Camera', screen: 'Screen' };
const lengthOf = (take: Kept) => formatDuration(take.seconds);

/** A voice-over goes back to its place, everything else into the media. */
async function add(take: Kept): Promise<void> {
  const keeper = await Keeper.find(take.id);
  const made = keeper ? await keeper.files() : [], p = getProject(), place = take.time !== undefined && p?.id === take.projectId ? { time: take.time, mode: 'connect' as const, pinned: false } : undefined;
  // Another tab was faster.
  if (!keeper) { await lookForKept(); return; }
  if (!made.length) { await keeper.forget(); await lookForKept(); notify({ kind: 'error', text: 'Nothing of this recording could be read.' }); return; }
  const adding = importTo(made.map((m) => m.file), place);
  void keeper.settle(made);
  await lookForKept();
  const [item] = await adding;
  if (item && !place) window.dispatchEvent(new CustomEvent('rushes:reveal-media', { detail: { id: item.id } }));
}
async function throwAway(take: Kept): Promise<void> {
  if (!(await confirm({ title: `Throw away the recording of ${lengthOf(take)}?`, detail: 'It cannot be brought back.', action: 'Throw away', tone: 'danger' }))) return;
  await (await Keeper.find(take.id))?.forget();
  await lookForKept();
}

/** Offers recordings that a crash, a reload or a failed upload left behind. */
export function Unfinished({ floating }: { floating?: boolean }) {
  const list = useKept((s) => s.list), take = list[0], open = useEditor((s) => s.project?.id), [busy, setBusy] = useState('');
  const isRecording = [useVoice((s) => s.phase), useCapture((s) => s.phase)].some((x) => x === 'countdown' || x === 'recording');
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void lookForKept(); };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);
  if (!take || isRecording) return null;
  const elsewhere = take.projectId !== open && take.projectName;
  return (
    <div className={cx(css.card, floating && css.floating)} role="region" aria-label="Recording that was not saved">
      <p>A recording of {lengthOf(take)} was not {take.finished ? 'saved' : 'finished'}.</p>
      <p className={css.detail}>{take.files.map((f, i) => (i ? WHAT[f.kind].toLowerCase() : WHAT[f.kind])).join(' and ')}{elsewhere && `, made in “${elsewhere}”`}{list.length > 1 && `, ${list.length - 1} more after this`}</p>
      <div className={css.buttons}>
        <Button size="s" busy={busy === take.id} onClick={() => { setBusy(take.id); void add(take).finally(() => setBusy('')); }}>Add it</Button>
        <Button size="s" variant="quiet" disabled={busy === take.id} onClick={() => void throwAway(take)}>Throw away</Button>
      </div>
    </div>
  );
}
