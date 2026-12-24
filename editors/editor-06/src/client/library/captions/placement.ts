// When each part of a script is said: from the recognised words if there are any, otherwise from the pauses.
import { useEffect, useMemo, useState } from 'react';
import { timeTranscript, type Range } from '@shared/audio';
import { projectDuration } from '@shared/timing';
import type { Cue } from '../../edit/ops';
import { placeScript } from '../../speech/align';
import type { CaptionShape } from '../../speech/compose';
import { useSpeech, useSpeechAvailable } from '../../speech/state';
import { useHeardWords, type SpeechPlace } from '../../speech/tracks';
import { count } from '../../speech/words';
import { messageOf } from '../../state/api';
import { getMedia, getProject } from '../../state/store';
import { formatDuration } from '../../ui';
import { speechOn } from './speech';

/** With fewer of its words in the video, the script is about something else. */
const FITS = 0.4;

export interface Placement {
  cues: Cue[];
  loading: boolean;
  /** What was found, for people. */
  state: string;
  /** What they should know before they go on. */
  note: string;
  /** Files that could be listened to for exact times. */
  unheard: string[];
}

/** `given`: a text, or captions that shall stay as they are. */
export function usePlacement(given: string | string[], place: SpeechPlace, within: Range | null, lines: CaptionShape): Placement {
  const { files, tracks, project: p } = place, heard = useHeardWords(place), known = useSpeech((s) => s.known), hears = useSpeechAvailable(), whole = typeof given === 'string';
  const listened = files.length > 0 && files.every((id) => known[id]?.status === 'done'), end = p ? projectDuration(p) : 0;
  const words = useMemo(() => (within ? heard.filter((w) => (w.start + w.end) / 2 >= within.start && (w.start + w.end) / 2 < within.end) : heard), [heard, within]);
  const empty = whole ? !given.trim() : !given.length;
  const exact = useMemo(() => (listened && words.length && !empty ? placeScript(given, words, lines, end) : null), [listened, words, given, lines, end, empty]);
  const fits = !!exact && exact.found >= FITS, { speech, state } = useSound(tracks, within);
  const guess = useMemo(() => (speech && !fits ? timeTranscript(given, speech, whole ? lines : { maxChars: 1000, maxLines: 1 }) : []), [given, speech, lines, whole, fits]);
  const unheard = hears ? files.filter((id) => known[id] === null || known[id]?.status === 'failed') : [];
  if (exact && fits) return { cues: exact.cues, loading: false, state: `${Math.round(exact.found * 100)} % of the words were found in the video`, note: exact.missing ? `${count(exact.missing, whole ? 'part of the script' : 'caption', whole ? 'parts of the script' : undefined)} ${exact.missing === 1 ? 'is' : 'are'} not said in the video and will be left out.` : '', unheard };
  const seconds = speech?.reduce((n, r) => n + r.end - r.start, 0) ?? 0;
  return {
    cues: guess, loading: state === 'loading', unheard,
    state: state === 'loading' ? 'Looking for speech' : state === 'error' ? 'The sound is not prepared yet. Try again in a moment.' : speech?.length ? `Speech found: ${formatDuration(seconds)} in ${count(speech.length, 'part')}` : tracks.length ? 'No speech was found there' : 'Choose where somebody speaks',
    note: exact ? 'This is not what is said in the video, so the times are only a guess from the pauses.' : '',
  };
}

function useSound(tracks: readonly string[], within: Range | null): { speech: Range[] | null; state: 'loading' | 'ready' | 'error' } {
  const [result, setResult] = useState<{ speech: Range[] | null; state: 'loading' | 'ready' | 'error' }>({ speech: null, state: 'loading' });
  const key = tracks.join();
  useEffect(() => {
    const p = getProject();
    let gone = false;
    setResult((r) => ({ ...r, state: 'loading' }));
    if (p) speechOn(p, tracks, getMedia, within).then((speech) => { if (!gone) setResult({ speech, state: 'ready' }); }, (e: unknown) => { if (!gone) { console.warn(messageOf(e)); setResult({ speech: null, state: 'error' }); } });
    return () => { gone = true; };
  }, [key, within]);
  return result;
}
