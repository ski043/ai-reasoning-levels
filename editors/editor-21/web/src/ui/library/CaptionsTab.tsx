import { FileDown, FileUp, Plus, Trash2, WandSparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Caption, type Project, clamp } from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { CAPTION_STYLES } from '../../../../shared/presets.ts';
import { api } from '../../api.ts';
import { pickFiles } from '../../actions.ts';
import { timecode } from '../../format.ts';
import { parseSrt, toCaptions, toSrt } from '../../srt.ts';
import { useEditor } from '../../state/editor.ts';
import { flush } from '../../state/persist.ts';
import { toast } from '../../state/toasts.ts';
import { useTransport } from '../../state/transport.ts';

const LANGUAGES = [
  ['en', 'English'],
  ['de', 'German'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['nl', 'Dutch'],
  ['pl', 'Polish'],
  ['tr', 'Turkish'],
  ['ru', 'Russian'],
  ['ja', 'Japanese'],
  ['zh', 'Chinese'],
  ['ko', 'Korean'],
  ['hi', 'Hindi'],
] as const;

export function setCaptions(label: string, items: Caption[]): void {
  useEditor.getState().edit(label, (p) => {
    p.captions = { style: p.captions?.style ?? structuredClone(CAPTION_STYLES[0]!.style), items, hidden: false };
  });
}

function editCaptions(label: string, change: (p: Project) => void, key?: string): void {
  useEditor.getState().edit(label, change, key);
}

function Generate() {
  const [available, setAvailable] = useState(true);
  const [language, setLanguage] = useState(() => localStorage.getItem('kerf.language') ?? 'en');
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    void api.status().then((s) => setAvailable(s.captions));
  }, []);

  const run = async () => {
    const id = useEditor.getState().project!.id;
    localStorage.setItem('kerf.language', language);
    setProgress(0);
    try {
      await flush();
      let job = await api.transcribe(id, language);
      while (job.status !== 'done' && job.status !== 'failed') {
        await new Promise((r) => setTimeout(r, 600));
        job = await api.job(job.id);
        setProgress(job.progress);
      }
      if (job.status === 'failed') throw new Error(job.error ?? 'Captioning failed.');
      if (useEditor.getState().project!.id !== id) return;
      const items = toCaptions(job.words ?? []);
      if (!items.length) throw new Error('No speech was recognised.');
      setCaptions('Generate captions', items);
      toast(`${items.length} captions added. Check the wording and pick a style.`, 'success');
    } catch (e) {
      toast((e as Error).message, 'error', 8000);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="generate">
      <div className="row">
        <select value={language} onChange={(e) => setLanguage(e.target.value)} aria-label="Spoken language" disabled={progress !== null}>
          {LANGUAGES.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <button className="wide primary" onClick={() => void run()} disabled={progress !== null || !available} data-testid="auto-captions">
          <WandSparkles size={15} />
          {progress === null ? 'Caption the speech' : `Listening… ${Math.round(progress * 100)}%`}
        </button>
      </div>
      {progress !== null && <progress value={progress} max={1} />}
      <p className="hint">
        {available ? 'Speech recognition runs on your own server. Nothing is sent anywhere.' : 'The speech model is not installed. Run ./setup.sh once with an internet connection.'}
      </p>
    </div>
  );
}

export function CaptionsTab() {
  const captions = useEditor((s) => s.project!.captions);
  const fps = useEditor((s) => s.project!.fps);
  const selection = useEditor((s) => s.selection);
  const active = useTransport((s) => captions?.items.find((c) => s.time >= c.start - 1e-6 && s.time < c.end - 1e-6)?.id);
  const items = captions?.items ?? [];

  const add = () => {
    const t = useTransport.getState().time;
    const id = ops.newId('k');
    editCaptions('Add caption', (p) => {
      p.captions ??= { style: structuredClone(CAPTION_STYLES[0]!.style), items: [] };
      const next = p.captions.items.find((c) => c.start > t);
      const inside = p.captions.items.find((c) => t >= c.start && t < c.end);
      const start = ops.snapFrame(inside ? inside.end : t, p.fps);
      const end = ops.snapFrame(Math.min(start + 2, next && next.start > start ? next.start : start + 2), p.fps);
      p.captions.items.push({ id, start, end: Math.max(end, start + 0.2), text: 'New caption' });
      p.captions.items.sort((a, b) => a.start - b.start);
    });
    useEditor.getState().select([{ kind: 'caption', id }]);
  };

  const importSrt = () =>
    pickFiles(async (files) => {
      const parsed = parseSrt(await files[0]!.text());
      if (!parsed.length) return toast('No captions were found in that file.', 'error');
      setCaptions('Import captions', parsed);
    }, '.srt,.vtt,text/plain');

  const exportSrt = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toSrt(items)], { type: 'text/plain' }));
    a.download = `${useEditor.getState().project!.name}.srt`;
    a.click();
  };

  return (
    <div className="panel">
      <Generate />
      <h3>Style</h3>
      <div className="chips">
        {CAPTION_STYLES.map((s) => (
          <button
            key={s.id}
            data-caption-style={s.id}
            onClick={() =>
              editCaptions('Caption style', (p) => {
                p.captions = { items: p.captions?.items ?? [], hidden: false, style: structuredClone(s.style) };
              })
            }
            className={captions && captions.style.font === s.style.font && captions.style.mode === s.style.mode ? 'on' : ''}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="row">
        <button className="wide" onClick={add}>
          <Plus size={14} />
          Add line
        </button>
        <button className="wide" onClick={importSrt}>
          <FileUp size={14} />
          Import SRT
        </button>
        <button className="wide" onClick={exportSrt} disabled={!items.length}>
          <FileDown size={14} />
          Save SRT
        </button>
      </div>
      {items.length > 0 && (
        <>
          <div className="caption-list">
            {items.map((c) => (
              <div
                key={c.id}
                className={`caption-row${active === c.id ? ' active' : ''}${selection.some((r) => r.id === c.id) ? ' selected' : ''}`}
                onClick={() => {
                  useEditor.getState().select([{ kind: 'caption', id: c.id }]);
                  useTransport.getState().seek(Math.ceil(c.start * fps - 1e-4) / fps);
                }}
              >
                <time>{timecode(c.start, fps)}</time>
                <textarea
                  value={c.text}
                  rows={Math.max(1, Math.ceil(c.text.length / 30))}
                  aria-label="Caption text"
                  onChange={(e) =>
                    editCaptions(
                      'Edit caption',
                      (p) => {
                        const x = p.captions!.items.find((i) => i.id === c.id)!;
                        x.text = e.target.value;
                      },
                      `caption:${c.id}`,
                    )
                  }
                />
                <button
                  className="icon"
                  aria-label="Delete caption"
                  onClick={(e) => {
                    e.stopPropagation();
                    editCaptions('Delete caption', (p) => void (p.captions!.items = p.captions!.items.filter((i) => i.id !== c.id)));
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            ))}
          </div>
          <div className="row">
            <button
              className="wide"
              onClick={() =>
                editCaptions('Shift captions', (p) => {
                  const t = useTransport.getState().time;
                  const first = p.captions!.items[0]!;
                  const delta = clamp(t - first.start, -first.start, 1e6);
                  for (const c of p.captions!.items) {
                    (c.start += delta), (c.end += delta);
                    for (const w of c.words ?? []) (w.start += delta), (w.end += delta);
                  }
                })
              }
              title="Move all captions so the first one starts at the playhead"
            >
              Start at playhead
            </button>
            <button className="wide" onClick={() => editCaptions('Remove captions', (p) => void (p.captions = null))}>
              Remove all
            </button>
          </div>
        </>
      )}
    </div>
  );
}
