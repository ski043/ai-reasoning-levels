import { ArrowLeft, Play } from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { frameToTime, timeToFrame } from '@shared/timing';
import { NAMES } from '../app/words';
import { player } from '../engine/player';
import { useSettledProject } from '../library/common/hooks';
import { Button, Checkbox, EmptyState, formatDuration, IconButton, SliderField, stored, VirtualList } from '../ui';
import type { Analysis } from './analysis';
import { cutsFor, pauseCuts, SHORTEST_PAUSE, type Span, type WordSpan } from './cut';
import { wordNow } from './lines';
import { count, pauseLength } from './words';
import css from './Cleanup.module.css';

export type CleanupKind = 'pauses' | 'fillers' | 'tries';

/** Something that can go, with the words around it. */
interface Entry { key: string; at: number; name: ReactNode; before: string; after: string; /** On from the start. */ sure: boolean; /** Why it is not. */ doubt?: string; words?: WordSpan; pause?: number; sound?: Span }

const ROW = 40;
const AROUND = 4;
/** People breathe between sentences for up to half a second. */
const PAUSES = { over: 0.6, keep: 0.3 };
const pauseSettings = stored('speech.pauses', PAUSES);

function entriesOf(kind: CleanupKind, { words, pauses, fillers, tries, sounds }: Analysis, over: number): Entry[] {
  const text = (from: number, to: number) => words.slice(Math.max(0, from), Math.max(0, to)).map((w) => w.text).join(' ');
  const around = ({ from, to }: WordSpan) => ({ at: words[from].start, before: text(from - AROUND, from), after: text(to + 1, to + 1 + AROUND) });
  if (kind === 'pauses') return pauses.flatMap((x, i) => (x.length < over ? [] : [{ key: `p${x.at}`, at: x.start, name: pauseLength(x.length), before: text(x.at - AROUND, x.at), after: text(x.at, x.at + AROUND), sure: true, pause: i }]));
  if (kind === 'fillers') return [
    ...fillers.map((f): Entry => ({ key: `f${f.from}`, ...around(f), name: text(f.from, f.to + 1), sure: f.sound, words: f })),
    ...sounds.map((s): Entry => { const next = wordNow(words, s.start) + 1; return { key: `s${s.start}`, at: s.start, before: text(next - AROUND, next), name: 'unclear sound', after: text(next, next + AROUND), sure: false, sound: s }; }),
  ].sort((a, b) => a.at - b.at);
  return tries.map((t) => ({ key: `t${t.from}`, at: words[t.from].start, name: text(t.from, t.to + 1), before: '', after: '', sure: t.sure, doubt: t.sure ? undefined : 'Another ending', words: t }));
}

const WORDS: Record<CleanupKind, { title: string; explain: string; none: string; noun: string; verb: string; done: string }> = {
  pauses: { title: NAMES.pauses, explain: '', none: 'No pause is that long', noun: 'pause', verb: 'Remove', done: 'removed' },
  fillers: { title: 'Remove filler words', explain: 'Sounds like “um” are chosen already. Listen to the others before you choose them.', none: 'No filler words were heard', noun: 'filler word', verb: 'Remove', done: 'removed' },
  tries: { title: 'Remove first tries', explain: 'You said these sentences again straight away. The last take of each stays. Those with another ending are for you to choose.', none: 'Nothing was said twice', noun: 'first try', verb: 'Remove', done: 'removed' },
};
const plural = (kind: CleanupKind, n: number) => count(n, WORDS[kind].noun, kind === 'tries' ? 'first tries' : undefined);

/** A list of everything that would go, to listen to and to untick, before it goes in one step. */
export function Cleanup({ kind, data, onBack, onCut }: { kind: CleanupKind; data: Analysis; onBack(): void; onCut(label: string, done: string, cuts: Span[]): void }) {
  const fps = useSettledProject()?.fps ?? 30, settings = pauseSettings.use(), say = WORDS[kind];
  const entries = useMemo(() => entriesOf(kind, data, settings.over), [kind, data, settings.over]);
  /** What people have ticked or unticked themselves. */
  const [own, setOwn] = useState<ReadonlyMap<string, boolean>>(new Map());
  const isOn = (e: Entry) => own.get(e.key) ?? e.sure, on = entries.filter(isOn);
  const cuts = useMemo(() => {
    const place = data.place();
    if (!place || !on.length) return [];
    return kind === 'pauses' ? pauseCuts(place, on.map((e) => data.pauses[e.pause!]), settings.keep) : cutsFor(place, on.flatMap((e) => e.words ?? []), on.flatMap((e) => e.sound ?? []));
  }, [data, kind, entries, own, settings.keep]);
  const gone = cuts.reduce((n, c) => n + c.end - c.start, 0);
  const listen = (e: Entry) => { player.seek(timeToFrame(Math.max(0, e.at - 1.2), fps)); player.play(); };
  const all = on.length === entries.length ? true : on.length ? 'mixed' as const : false;
  return (
    <section className={css.cleanup} aria-label={say.title}>
      <header className={css.head}><IconButton icon={ArrowLeft} label="Back to the text" onClick={onBack} /><h3>{say.title}</h3></header>
      {kind === 'pauses' ? <div className={css.settings}>
        <SliderField label="Longer than" unit="s" min={SHORTEST_PAUSE} max={5} step={0.1} value={settings.over} defaultValue={PAUSES.over} onChange={(over) => pauseSettings.set((s) => ({ over, keep: Math.min(s.keep, over) }))} />
        <SliderField label="Leave" unit="s" min={0.1} max={1.5} step={0.05} value={settings.keep} defaultValue={PAUSES.keep} hint="What is left of each pause. Very short pauses sound breathless." onChange={(keep) => pauseSettings.set((s) => ({ ...s, keep: Math.min(keep, s.over) }))} />
      </div> : <p className={css.explain}>{say.explain}</p>}
      {entries.length > 0 && <div className={css.all}><Checkbox checked={all} onChange={(v) => setOwn(new Map(entries.map((e) => [e.key, v])))}>{plural(kind, entries.length)}</Checkbox></div>}
      <div className={css.list}>
        <VirtualList
          label={say.title} items={entries} keyOf={(e) => e.key} itemHeight={ROW}
          render={(e) => <Line entry={e} on={isOn(e)} onChange={(v) => setOwn((m) => new Map(m).set(e.key, v))} onListen={() => listen(e)} />}
          empty={kind === 'pauses' ? <NoPauses longest={Math.max(0, ...data.pauses.map((x) => x.length))} onUse={(over) => pauseSettings.set((s) => ({ over, keep: Math.min(s.keep, over) }))} /> : <EmptyState title={say.none} />}
        />
      </div>
      <footer className={css.foot}>
        <p role="status">{cuts.length ? `The video gets ${gone < 60 ? `${gone.toFixed(1)} s` : formatDuration(gone)} shorter` : ''}</p>
        <Button wide variant="primary" disabled={!cuts.length} onClick={() => onCut(`${say.verb} ${plural(kind, on.length)}`, `${plural(kind, on.length)} ${say.done}`, cuts)}>{on.length ? `${say.verb} ${plural(kind, on.length)}` : say.title}</Button>
      </footer>
    </section>
  );
}

/** Shorter pauses than people asked for are named, so that nobody thinks there are none. */
function NoPauses({ longest, onUse }: { longest: number; onUse(over: number): void }) {
  if (longest < SHORTEST_PAUSE) return <EmptyState title="No pauses were found" detail={`Between the words it is never quiet for more than ${pauseLength(SHORTEST_PAUSE)}.`} />;
  return <EmptyState title={WORDS.pauses.none} detail={`The longest one is ${pauseLength(longest)}.`} action={<Button onClick={() => onUse(Math.floor(longest * 10) / 10)}>Show it</Button>} />;
}

const Line = memo(function Line({ entry: e, on, onChange, onListen }: { entry: Entry; on: boolean; onChange(on: boolean): void; onListen(): void }) {
  return (
    <div className={css.entry} data-goes={on && e.pause === undefined ? '' : undefined}>
      <Checkbox className={css.tick} checked={on} onChange={onChange}>
        <span className={css.time}>{formatDuration(e.at)}</span>
        <span className={css.context}>{e.before && <span className={css.side}>{e.before}</span>}<b>{e.name}</b>{e.after && <span>{e.after}</span>}{e.doubt && <i className={css.doubt}>{e.doubt}</i>}</span>
      </Checkbox>
      <IconButton icon={Play} filled size="s" label={`Listen at ${formatDuration(e.at)}`} onClick={onListen} />
    </div>
  );
}, (a, b) => a.entry === b.entry && a.on === b.on);
