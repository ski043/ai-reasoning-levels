import { useDeferredValue, useMemo, useState } from 'react';
import { splitCaptions } from '@shared/audio';
import { frameToTime, projectDuration } from '@shared/timing';
import type { Title } from '@shared/types';
import * as ops from '../../edit/ops';
import { ListeningStrip } from '../../speech/ListeningStrip';
import { SpeechChoices } from '../../speech/SpeechChoices';
import { shapeFor } from '../../speech/compose';
import { useSpeechAvailable } from '../../speech/state';
import { speechLanguage, useListening, useSpeechPlace } from '../../speech/tracks';
import { count } from '../../speech/words';
import { stop, tryAgain } from '../../speech/writing';
import { commit, useEditor } from '../../state/store';
import { Button, Checkbox, Dialog, formatDuration, Segmented, SliderField, Spinner, TextArea, toast } from '../../ui';
import { useRemembered } from '../common/remember';
import { settleNewCaptions, shapeHere, shapeOf } from './fit';
import { usePlacement } from './placement';
import { setShape, useShape } from './state';
import css from './ScriptDialog.module.css';

const WIDE = { width: 16, height: 9 };
const inOneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Turns a script into captions that appear when their words are said. `again`: with the captions that are there. */
export function ScriptDialog({ again, captions, onClose }: { again: boolean; captions: readonly Title[]; onClose(): void }) {
  const place = useSpeechPlace(), { project, files } = place, hears = useSpeechAvailable(), language = speechLanguage.use(), range = useEditor((s) => s.range), picture = project ?? WIDE, wish = useShape(picture);
  const [script, setScript] = useRemembered(`captions.script.${project?.id}`, ''), [replace, setReplace] = useState(true), [onlyRange, setOnlyRange] = useState(false);
  const text = useDeferredValue(script), listening = useListening(files);
  const lines = useMemo(() => (project ? shapeHere(project, wish, [text]) : wish), [project, wish, text]);
  // Captions that are there stay as they are; only their times are new.
  const given = useMemo(() => (again ? captions.map((c) => inOneLine(c.text)).filter(Boolean) : text), [again, captions, text]);
  const { cues, loading, state, note, unheard } = usePlacement(given, place, onlyRange ? range : null, lines);
  const waiting = useMemo(() => (cues.length || again ? 0 : splitCaptions(text, lines).length), [cues, text, lines, again]);

  const add = () => {
    const done = commit(again ? 'Time captions again' : 'Add captions from script', (p, ctx) => {
      const end = projectDuration(p) - frameToTime(1, p.fps);
      const written = new Map(again ? captions.map((c) => [inOneLine(c.text), c.text]) : []);
      const fitting = cues.filter((c) => c.start < end).map((c) => ({ ...c, text: written.get(c.text) ?? c.text }));
      const r = ops.addCaptions(p, ctx, fitting, { replace: again || replace });
      return { ...r, project: settleNewCaptions(r.project, p, r.select, again ? shapeOf(captions) : wish) };
    }, { select: [] });
    if (done) toast({ title: again ? 'The captions have new times' : `${count(cues.length, 'caption')} added`, detail: 'Play the video and correct what does not fit.', tone: 'success' });
    onClose();
  };
  return (
    <Dialog
      open size="l" title={again ? 'Time all captions again' : 'Time a script to the speech'} onOpenChange={(open) => { if (!open) onClose(); }}
      description={again ? 'Rushes looks for the speech and gives every caption a new place. The words stay.' : `Write or paste what is said, from start to end. Rushes looks for the speech in your video and gives every sentence its time. ${hears ? 'Names and spelling stay as you write them.' : 'It does not listen to the words, so check the result.'}`}
      footerStart={<span className={css.found} role="status">{loading && <Spinner size={12} />}{state}</span>}
      footer={<><Button size="l" onClick={onClose}>Cancel</Button><Button variant="primary" size="l" disabled={!cues.length} onClick={add}>{again ? 'Set new times' : cues.length ? `Add ${count(cues.length, 'caption')}` : 'Add captions'}</Button></>}
    >
      <div className={css.columns}>
        {!again && <div className={css.write}><TextArea autoFocus label="Script" minRows={16} maxRows={16} value={script} onChange={setScript} placeholder="Today I want to show you three things that changed how I edit my videos. A new line always starts a new caption." /></div>}
        <div className={css.side}>
          {listening ? <div className={css.listening}><ListeningStrip listening={listening} onCancel={() => void stop([...listening.files, ...listening.failed])} onRetry={() => void tryAgain(listening.failed, language)} /></div>
            : unheard.length > 0 && <div className={css.offer}><p>Rushes can listen to the words first. Then every one of them gets its exact time.</p><Button onClick={() => void tryAgain(unheard, language)}>Listen to the words</Button></div>}
          <SpeechChoices place={place} language={language} onLanguage={unheard.length ? (code) => speechLanguage.set(code) : undefined} />
          {!again && <div className={css.rows}>
            <SliderField label="Line length" min={8} max={60} step={1} value={wish.maxChars} defaultValue={shapeFor(picture).maxChars} onChange={(maxChars) => setShape(picture, { maxChars })} hint="Most characters in a line. About 18 suit tall videos, about 42 wide ones." />
          </div>}
          {!again && <Segmented wide label="Lines per caption" value={String(wish.maxLines)} onChange={(v) => setShape(picture, { maxLines: Number(v) })} options={[{ value: '1', label: 'One line' }, { value: '2', label: 'Two lines' }]} />}
          {range && <Checkbox checked={onlyRange} onChange={setOnlyRange}>Only between in and out point</Checkbox>}
          {!again && captions.length > 0 && <Checkbox checked={replace} onChange={setReplace}>{`Replace the ${captions.length} captions that are there`}</Checkbox>}
          {note && <p className={css.warning} role="status">{note}</p>}
          <ol className={css.preview} aria-label="Result">
            {cues.slice(0, 60).map((c, i) => <li key={i}><span>{formatDuration(c.start, true)}</span><p>{c.text}</p></li>)}
            {!cues.length && <li className={css.note}>{waiting ? `${count(waiting, 'caption')} ${waiting === 1 ? 'is' : 'are'} waiting for speech` : 'The captions appear here with their times'}</li>}
          </ol>
        </div>
      </div>
    </Dialog>
  );
}
