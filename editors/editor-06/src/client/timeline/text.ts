// Times as they stand in bubbles next to the pointer.
import { timeToFrame } from '@shared/timing';
import { getProject } from '../state/store';
import { formatDuration, formatPosition, formatSpan, isMac } from '../ui';

const fps = () => getProject()?.fps ?? 30;
const frames = (seconds: number) => timeToFrame(seconds, fps());
/** "0:04", and with frames "0:04 12f". */
export const clock = (seconds: number): string => formatPosition(frames(seconds), fps());
/** "12f", "1s 15f" */
export const span = (seconds: number): string => formatSpan(frames(seconds), fps());
/** A length in a sentence: "5.2 s", from a minute on "1:05.2". */
export const lasting = (seconds: number): string => (seconds < 59.95 ? `${seconds.toFixed(1)} s` : formatDuration(seconds, true));
/** "+5f", "−1s 15f" */
export const change = (seconds: number): string => `${frames(seconds) < 0 ? '−' : '+'}${span(seconds)}`;
/** The Alt key as it is written on the keyboard, for hints. */
export const ALT = isMac ? '⌥' : 'Alt';
