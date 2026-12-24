import type { MediaItem } from '@shared/types';
import { aspectName, clockTime, dayName, fileSize, fpsText, plural, sizeText } from '../../../app/words';
import { allItems } from '../../../edit/ops';
import { formatDuration } from '../../../ui';
import { useSettledProject } from '../../common/hooks';
import css from './Facts.module.css';

const TYPES = { video: 'Video', audio: 'Sound', image: 'Picture' } as const;
const db = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('-', '−')}`;

/** Loudness in words that help: compared with what YouTube plays. */
function loudness(m: MediaItem): string | null {
  if (!m.hasAudio) return null;
  if (m.derived.audio === 'pending') return 'Being measured';
  if (m.loudness === null) return m.derived.audio === 'failed' ? 'Could not be measured' : 'Silent';
  const off = m.loudness + 14, word = Math.abs(off) <= 1.5 ? 'just right for YouTube' : off < 0 ? (off < -8 ? 'very quiet' : 'a little quiet') : 'loud';
  return `${db(m.loudness)} LUFS, ${word}`;
}

function factsOf(m: MediaItem, uses: number): [string, string][] {
  const list: ([string, string | null])[] = [
    ['Type', [TYPES[m.type], ...new Set([/\.(\w+)$/.exec(m.name)?.[1] ?? '', m.codec ?? ''].map((x) => x.toUpperCase()))].filter(Boolean).join(', ')],
    ['Picture', m.width && m.height ? `${sizeText(m.width, m.height)}, ${aspectName(m.width, m.height)}` : null],
    ['Frame rate', m.type === 'video' && m.fps ? fpsText(m.fps) : null],
    ['Length', m.duration !== null ? formatDuration(m.duration, true) : null],
    ['Colours', m.type === 'audio' ? null : `${m.hdr ? 'HDR, shown as normal colours' : 'Normal'}${m.alpha ? ', with transparency' : ''}`],
    ['Loudness', m.type === 'video' && !m.hasAudio ? 'No sound' : loudness(m)],
    ['Peak', m.peak !== null && m.hasAudio ? (m.peak > 0 ? `${db(20 * Math.log10(m.peak))} dB${m.peak >= 0.999 ? ', distorted' : ''}` : 'Silent') : null],
    ['File size', fileSize(m.size)],
    ['Added', `${dayName(m.createdAt)}, ${clockTime(m.createdAt)}`],
    ['Timeline', uses ? `Used ${plural(uses, 'time')}` : 'Not used yet'],
  ];
  return list.filter((x): x is [string, string] => x[1] !== null);
}

export function Facts({ media: m }: { media: MediaItem }) {
  const p = useSettledProject(), uses = p ? allItems(p).filter((x) => (x.item as { mediaId?: string }).mediaId === m.id).length : 0;
  return <dl className={css.facts}>{factsOf(m, uses).map(([name, value]) => <div key={name} className={css.fact}><dt>{name}</dt><dd title={value}>{value}</dd></div>)}</dl>;
}
