import { useEffect, useMemo } from 'react';
import type { MediaItem } from '@shared/types';
import { cx, formatDuration, pressWithoutFocus, VirtualList } from '../ui';
import { around, whereSaid, type Said } from './said';
import { lookThrough, useSpeech, useSpeechAvailable } from './state';
import css from './SaidInFiles.module.css';

/** Where the words typed into the search for files are said in them. */
export function useSaid(files: readonly MediaItem[], query: string): Said[] {
  const words = useSpeech((s) => s.words), there = useSpeechAvailable(), asked = there && query.trim() !== '';
  useEffect(() => { if (asked) void lookThrough(files.map((m) => m.id)); }, [asked, files]);
  return useMemo(() => (asked ? whereSaid(files, query, words) : []), [asked, files, query, words]);
}

const ROW = 40;
/** The picture and the first sound of the word come a moment later. */
const RUN_UP = 0.2;

/** `alone`: no name fits, so there is room for the whole list. */
export function SaidInFiles({ said, alone, onOpen }: { said: readonly Said[]; alone: boolean; onOpen(mediaId: string, at: number): void }) {
  return (
    <section className={cx(css.root, alone && css.alone)} aria-label="Said in your files">
      <h3 className={css.title}><span>Said in your files</span><span className={css.count} role="status">{said.length}</span></h3>
      <VirtualList
        label="Places where it is said" className={css.list} items={said} itemHeight={ROW} keyOf={(x) => `${x.media.id} ${x.from}`}
        render={(x) => <Place said={x} onOpen={onOpen} />}
      />
    </section>
  );
}

function Place({ said, onOpen }: { said: Said; onOpen(mediaId: string, at: number): void }) {
  const { before, found, after } = around(said), at = said.words[said.from].start, time = formatDuration(at);
  return (
    <button type="button" className={css.place} onMouseDown={pressWithoutFocus} title={`Show ${said.media.name} at ${time}`} onClick={() => onOpen(said.media.id, Math.max(0, at - RUN_UP))}>
      <span className={css.time}>{time}</span>
      <span className={css.words}>{before} <mark>{found}</mark> {after}</span>
      <span className={css.name}>{said.media.name}</span>
    </button>
  );
}
