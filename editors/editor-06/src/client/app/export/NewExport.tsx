import { AudioLines } from 'lucide-react';
import { useMemo } from 'react';
import { YOUTUBE_LOUDNESS } from '@shared/audio';
import { frameToTime, timeToFrame } from '@shared/timing';
import { useExports, useProject } from '../../state/hooks';
import { getMedia } from '../../state/store';
import { Field, formatDuration, Segmented, Select, TextField, TimecodeField } from '../../ui';
import { fileSize, fpsText, sizeText } from '../words';
import { CheckList } from './CheckList';
import { demandOf, estimateSize, type Quality } from './estimate';
import { FORMATS, hasQuality, isSound, loudnessHelp, PODCAST_LOUDNESS, READY, type ExportForm } from './form';
import { Preview } from './Preview';
import { useLoudness } from './use-loudness';
import css from './Export.module.css';

const QUALITIES: { value: Quality; label: string; help: string; /** For a file with only sound. */ sound: string }[] = [
  { value: 'draft', label: 'Draft', help: 'Quick, to check the cut or send it around.', sound: 'A small file, good enough for speech.' },
  { value: 'standard', label: 'Standard', help: 'Right for YouTube and everything else.', sound: 'Right for podcasts and music.' },
  { value: 'high', label: 'Best', help: 'A larger file, for much movement or fine grain.', sound: 'The most an MP3 can hold, in a larger file.' },
];
const LEVELS = [{ value: 'mix', label: 'As mixed' }, { value: String(YOUTUBE_LOUDNESS), label: 'YouTube' }, { value: String(PODCAST_LOUDNESS), label: 'Podcast' }];

export function NewExport({ form, onLeave, onSubmit }: { form: ExportForm; onLeave(): void; onSubmit(): void }) {
  const p = useProject()!, past = useExports(), { size, quality, length, format, range } = form, sound = isSound(format), lufs = useLoudness(p, range);
  const need = useMemo(() => demandOf(p, getMedia, range?.start, range?.end), [p, range]);
  const bytes = estimateSize({ width: size.width, height: size.lines, fps: p.fps, duration: length }, quality, need, past, format);
  return (
    <div className={css.new}>
      <div className={css.look}>
        {sound ? <div className={css.preview}><AudioLines size={32} strokeWidth={1.5} aria-hidden /></div> : <Preview range={range} />}
        <dl className={css.facts}>
          <div><dt>Length</dt><dd>{formatDuration(length)}</dd></div>
          {!sound && <div><dt>Picture</dt><dd>{sizeText(size.width, size.lines)}{format === 'mp4' && `, ${fpsText(p.fps)}`}</dd></div>}
          <div><dt>File</dt><dd>{format.toUpperCase()}, about {fileSize(bytes)}</dd></div>
        </dl>
        <CheckList form={form} bytes={bytes} lufs={lufs} onLeave={onLeave} />
      </div>
      <form className={css.form} onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
        <Field label="Made for" help={READY.find((r) => r.value === form.ready)?.help ?? 'A choice here sets everything below.'}>
          <Segmented size="m" wide value={form.ready} options={READY} onChange={form.chooseReady} />
        </Field>
        <Field label="File name">{(ids) => <TextField {...ids} size="l" value={form.name} onChange={form.setName} suffix={`.${format}`} maxLength={150} placeholder="Untitled" />}</Field>
        <div className={css.pair}>
          <Field label="Format"><Select size="l" width="100%" value={format} options={FORMATS} onChange={(v) => form.choose({ format: v })} /></Field>
          {!sound && (
            <Field label="Size">
              <Select size="l" width="100%" value={size.value} options={form.sizes.map((s) => ({ value: s.value, label: s.label, detail: `${sizeText(s.width, s.lines)}${s.detail ? `, ${s.detail.toLowerCase()}` : ''}` }))} onChange={form.chooseSize} />
            </Field>
          )}
        </div>
        {hasQuality(format) && (
          <Field label="Quality" help={QUALITIES.find((q) => q.value === quality)![sound ? 'sound' : 'help']}>
            <Segmented size="m" wide value={quality} options={QUALITIES} onChange={(v) => form.choose({ quality: v })} />
          </Field>
        )}
        {format !== 'gif' && (
          <Field label="Loudness" help={loudnessHelp(lufs, form.loudness)}>
            <Segmented size="m" wide value={form.loudness === null ? 'mix' : String(form.loudness)} options={LEVELS} onChange={(v) => form.choose({ loudness: v === 'mix' ? null : Number(v) })} />
          </Field>
        )}
        <Field label="Part">
          <div className={css.part}>
            <Segmented size="m" label="Part of the video" value={range ? 'part' : 'whole'} options={[{ value: 'whole', label: 'Whole video' }, { value: 'part', label: 'From, to' }]} onChange={(v) => { if (v === 'part') form.startPart(); else form.setPart(null); }} />
            {range && <PartFields form={form} />}
          </div>
        </Field>
        <button type="submit" hidden />
      </form>
    </div>
  );
}

/** Where the part begins and ends. Only for this export: the in and out point of the timeline stay as they are. */
function PartFields({ form: { range, whole, setPart } }: { form: ExportForm }) {
  const { fps } = useProject()!, last = timeToFrame(whole, fps);
  if (!range) return null;
  const a = timeToFrame(range.start, fps), b = Math.min(last, timeToFrame(range.end, fps));
  const set = (from: number, to: number) => setPart({ start: frameToTime(from, fps), end: frameToTime(to, fps) });
  return (
    <span className={css.range}>
      <TimecodeField label="From" size="s" frame={a} fps={fps} max={last - 1} onCommit={(f) => set(f, Math.max(f + 1, b))} />
      <span aria-hidden>to</span>
      <TimecodeField label="To" size="s" frame={b} fps={fps} max={last} onCommit={(f) => set(Math.min(a, Math.max(0, f - 1)), Math.max(1, f))} />
    </span>
  );
}
