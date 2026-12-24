import { useMemo, useRef, useState } from 'react';
import type { Title } from '@shared/types';
import { captionCues, shapeFor } from '../../speech/compose';
import { SpeechChoices } from '../../speech/SpeechChoices';
import { useSpeech } from '../../speech/state';
import { speechLanguage, useHeardWords, useSpeechPlace } from '../../speech/tracks';
import { count } from '../../speech/words';
import { writeCaptions } from '../../speech/writing';
import { useEditor } from '../../state/store';
import { Button, Checkbox, Dialog, Field, formatDuration, Segmented, SliderField } from '../../ui';
import { shapeHere } from './fit';
import { setShape, useShape } from './state';
import css from './SpeechDialog.module.css';

const WIDE = { width: 16, height: 9 };

/** The first and best way to captions: Rushes listens to the video and writes down what is said. */
export function SpeechDialog({ captions, onClose }: { captions: readonly Title[]; onClose(): void }) {
  const place = useSpeechPlace(), { project: p, files, tracks } = place, range = useEditor((s) => s.range), language = speechLanguage.use(), go = useRef<HTMLButtonElement>(null);
  const [existing, setExisting] = useState<'replace' | 'keep'>('replace'), [onlyRange, setOnlyRange] = useState(false);
  const heard = useHeardWords(place), known = useSpeech((s) => s.known);
  const picture = p ?? WIDE, shape = useShape(picture);
  const media = useEditor((s) => s.media);
  const waiting = files.filter((id) => known[id]?.status !== 'done' || (language !== 'auto' && known[id]?.language !== language));
  const sample = useMemo(() => { const words = heard.slice(0, 60); return p ? captionCues(words, shapeHere(p, shape, words.map((w) => w.text))).slice(0, 4) : []; }, [heard, shape, p]);
  const write = () => {
    void writeCaptions({ tracks, language, shape, replace: existing === 'replace', range: onlyRange ? range : null });
    onClose();
  };
  return (
    <Dialog
      open size="m" title="Write captions from speech" initialFocus={go} onOpenChange={(open) => { if (!open) onClose(); }}
      description="Rushes listens to your video and writes down what is said, each word at its exact time. Nothing is sent to anybody else."
      footerStart={<span className={css.state} role="status">{!files.length ? '' : waiting.length ? `${formatDuration(waiting.reduce((n, id) => n + (media[id]?.duration ?? 0), 0))} to listen to` : 'Everything has been heard already'}</span>}
      footer={<><Button size="l" onClick={onClose}>Cancel</Button><Button ref={go} variant="primary" size="l" disabled={!files.length} onClick={write}>Write captions</Button></>}
    >
      <div className={css.choices}>
        <SpeechChoices place={place} language={language} onLanguage={(code) => speechLanguage.set(code)} />
        <Field label="Length">
          <div className={css.length}>
            <div className={css.rows}><SliderField label="Line length" min={8} max={60} step={1} value={shape.maxChars} defaultValue={shapeFor(picture).maxChars} onChange={(maxChars) => setShape(picture, { maxChars })} hint="Most characters in a line. About 18 suit tall videos, about 42 wide ones. Very short lines show only a word or two at a time." /></div>
            <Segmented wide label="Lines per caption" value={String(shape.maxLines)} onChange={(v) => setShape(picture, { maxLines: Number(v) })} options={[{ value: '1', label: 'One line' }, { value: '2', label: 'Two lines' }]} />
          </div>
        </Field>
        {sample.length > 0 && <ol className={css.sample} aria-label="Example">{sample.map((c, i) => <li key={i}><span>{formatDuration(c.start, true)}</span><p>{c.text}</p></li>)}</ol>}
        {captions.length > 0 && <Field label={`The ${count(captions.length, 'caption')} that ${captions.length === 1 ? 'is' : 'are'} there`}>
          <Segmented wide label="Captions that are there" value={existing} onChange={setExisting} options={[{ value: 'replace', label: 'Replace' }, { value: 'keep', label: 'Keep, fill the gaps' }]} />
        </Field>}
        {range && <Checkbox checked={onlyRange} onChange={setOnlyRange}>Only between in and out point</Checkbox>}
      </div>
    </Dialog>
  );
}
