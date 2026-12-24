// What the transcript knows about the video at this moment: words, pauses, fillers and first tries.
import { useMemo } from 'react';
import * as ops from '../edit/ops';
import { getMedia } from '../state/store';
import { cutPlace } from './cutting';
import { pausesIn, unbroken, type CutPlace, type Pause, type Span } from './cut';
import { fillersIn, type Filler } from './fillers';
import { heardSounds, type HeardWord } from './heard';
import { silenceIn, usePeaks } from './levels';
import { useSpeech } from './state';
import { firstTries, type Take } from './takes';
import { useHeardWords, type SpeechPlace } from './tracks';

export interface Analysis {
  words: readonly HeardWord[];
  pauses: readonly Pause[];
  fillers: readonly Filler[];
  tries: readonly Take[];
  /** Short sounds between the words that nobody could write down: many are an "uh". */
  sounds: readonly Span[];
  /** Only worked out when something is cut. */
  place(): CutPlace | null;
}

/** What takes longer is something else, such as music. */
const LONGEST_SOUND = 1.2;

export function useAnalysis(at: SpeechPlace): Analysis {
  const { project: p, tracks, files } = at, words = useHeardWords(at), peaks = usePeaks(files), known = useSpeech((s) => s.known);
  const pauses = useMemo(() => {
    if (!p) return [];
    const items = tracks.flatMap((t) => ops.itemsOn(p, t));
    return pausesIn(words, unbroken(items), silenceIn(items, peaks));
  }, [words, peaks]);
  const languages = files.map((id) => known[id]?.language ?? '').join();
  const fillers = useMemo(() => { const by = new Map(files.map((id, i) => [id, languages.split(',')[i] || null])); return fillersIn(words, (id) => by.get(id) ?? null); }, [words, files, languages]);
  const tries = useMemo(() => firstTries(words), [words]);
  const others = useSpeech((s) => s.others), sounds = useMemo(() => (p ? heardSounds(p, tracks, getMedia, words, (id) => others[id]).filter((x) => x.end - x.start < LONGEST_SOUND) : []), [words, others]);
  return useMemo(() => ({ words, pauses, fillers, tries, sounds, place: () => p && cutPlace(p, tracks, words, peaks) }), [words, pauses, fillers, tries, sounds, p, tracks, peaks]);
}
