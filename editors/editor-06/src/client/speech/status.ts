import { useMemo } from 'react';
import { useProject } from '../state/hooks';
import { getMedia } from '../state/store';
import { progressOf, useSpeech } from './state';
import { timeLeft } from './words';
import { useWriting } from './writing';

export interface SpeechStatus { /** The tool that waits for it. */ tool: 'captions' | 'transcript'; value: number | null; label: string }

/** What the recognition does for the open project, for the rail: it is seen whatever panel is open. */
export function useSpeechStatus(): SpeechStatus | null {
  const p = useProject(), writing = !!useWriting(p?.id);
  const text = useSpeech((s) => {
    const mine = Object.keys(s.known).filter((id) => getMedia(id)), now = progressOf(mine, s.known);
    if (!now?.files.length) return writing && !now?.failed.length ? '-1' : '';
    if (!now.part) return '-1';
    return `${Math.floor(now.part * 100)} ${now.left === null ? '' : timeLeft(now.left)}`;
  });
  return useMemo(() => {
    if (!text) return null;
    const [percent, ...left] = text.split(' '), value = Number(percent), doing = writing ? 'Writing captions' : 'Listening';
    return { tool: writing ? 'captions' : 'transcript', value: value < 0 ? null : value / 100, label: value < 0 ? doing : [`${doing}, ${value} %`, left.join(' ')].filter(Boolean).join(', ') };
  }, [text, writing]);
}
