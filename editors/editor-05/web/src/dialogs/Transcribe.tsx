import { useEffect, useRef, useState } from 'react';
import { LANGUAGES } from '../../../shared/text/languages.ts';
import { projectDuration } from '../../../shared/timeline/compile.ts';
import { cuesFromWords, withCues } from '../edit/captions.ts';
import { fillers, scriptOf } from '../edit/script.ts';
import { closeDialog, doc, edit, mediaOf, store, toast, useEditorShallow } from '../state/editor.ts';
import { hear, remember, setLanguage, speech } from '../state/speech.ts';
import { startStyle } from '../state/actions.ts';
import { Toggle } from '../inspector/parts.tsx';
import { useStore } from '../lib/store.ts';
import { Button, Progress, Row, Segmented, Sheet } from '../ui/kit.tsx';

/** Writes captions by listening to the video. */

type Length = 'long' | 'line' | 'short';
const MOST: Record<Length, number> = { long: 64, line: 34, short: 15 };

export function LanguageSelect({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <select className="field" aria-label="Spoken language" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="auto">Recognise by itself</option>
      {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
    </select>
  );
}

export function TranscribeSheet() {
  const s = useEditorShallow((x) => ({ have: x.doc.captions?.cues.length ?? 0, upright: x.doc.height > x.doc.width }));
  const language = useStore(speech, (x) => x.language);
  const [length, setLength] = useState<Length>(s.upright ? 'short' : 'long');
  const [english, setEnglish] = useState(false);
  const [clean, setClean] = useState(true);
  const [busy, setBusy] = useState<{ ready: number; text: string } | null>(null);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);

  const write = async () => {
    const mine = (work.current = new AbortController());
    setBusy({ ready: 0, text: '' });
    try {
      const heard = await hear({ language, english, signal: mine.signal, onProgress: (ready, text) => setBusy({ ready, text }) });
      if (!english) remember(heard);
      const words = scriptOf(doc(), mediaOf, (id) => heard.get(id)?.words);
      const spoken = english ? 'en' : [...heard.values()].find((h) => h.words.length)?.language ?? null;
      const out = new Set(clean ? fillers(words, spoken) : []);
      const cues = cuesFromWords(words.filter((_, i) => !out.has(i)).map(({ w, s: from, e }) => ({ w, s: from, e })), MOST[length]).map((c, _, all) => (c === all[all.length - 1] ? { ...c, end: Math.min(c.end, Math.max(projectDuration(doc()), c.start + 0.3)) } : c));
      if (cues.length === 0) { toast('Nobody speaks in this video, or it is too quiet.'); setBusy(null); return; }
      if (!edit('Write captions', (p) => withCues(p, startStyle(), () => cues), { select: [] })) { setBusy(null); return; }
      store.set({ panel: 'captions', panelOpen: true });
      closeDialog();
      toast(`${cues.length} captions were written. Please check the names in them.`, 'good');
    } catch (error) {
      if (mine.signal.aborted) return;
      toast((error as Error).message, 'bad');
      setBusy(null);
    }
  };
  const stop = () => { work.current?.abort(); setBusy(null); };
  return (
    <Sheet title="Captions from speech" width={520} className="transcribe" onClose={() => { stop(); closeDialog(); }}
      footer={busy ? <><span className="quiet grow">You can cancel. What was heard so far is kept.</span><Button onClick={stop}>Cancel</Button></> : <><span className="quiet grow">{s.have > 0 && `The ${s.have} captions you have now are replaced.`}</span><Button onClick={closeDialog}>Close</Button><Button kind="main" autoFocus onClick={() => void write()}>Write captions</Button></>}>
      {busy ? (
        <div className="hearing">
          <strong>{busy.ready === 0 ? 'Listening…' : `Listening… ${Math.round(busy.ready * 100)} %`}</strong>
          <Progress value={busy.ready} />
          <p className="quiet" aria-live="polite">{busy.text ? `… ${busy.text}` : 'The first words take a moment.'}</p>
        </div>
      ) : (
        <>
          <Row label="Spoken language"><LanguageSelect value={language} onChange={setLanguage} /></Row>
          <Row label="Write them in"><Segmented label="Write them in" value={english ? 'en' : 'same'} onChange={(v) => setEnglish(v === 'en')} options={[{ id: 'same', label: 'The same language' }, { id: 'en', label: 'English' }]} /></Row>
          <Row label="Length"><Segmented label="Length" value={length} onChange={setLength} options={[{ id: 'long', label: 'Two lines' }, { id: 'line', label: 'One line' }, { id: 'short', label: 'A few words' }]} /></Row>
          <Toggle label="Leave out “um” and repeated words" value={clean} onChange={setClean} />
          <p className="quiet">This happens on your own server. Nothing is sent to anybody else.</p>
        </>
      )}
    </Sheet>
  );
}
