// Jump cuts in one click: find the quiet parts of a clip and take them out.

import { Scissors } from 'lucide-react';
import { useEffect, useState } from 'react';
import { type Clip, durationOf, speedOf } from '../../../../shared/model.ts';
import * as ops from '../../../../shared/ops.ts';
import { findSilences, mediaById, removeRanges, targetClips } from '../../actions.ts';
import { seconds } from '../../format.ts';
import { useEditor } from '../../state/editor.ts';
import { useUi } from '../../state/ui.ts';
import { Modal } from '../Dialogs.tsx';
import { peaksFor } from '../timeline/assets.ts';

function Strip({ clip, ranges }: { clip: Clip; ranges: [number, number][] }) {
  const peaks = peaksFor(clip.mediaId);
  const length = clip.out - clip.in;
  const bars = 320;
  return (
    <svg className="silence-strip" viewBox={`0 0 ${bars} 64`} preserveAspectRatio="none" aria-hidden>
      {ranges.map(([a, b]) => (
        <rect key={a} className="cut" x={((a - clip.in) / length) * bars} width={Math.max(0.5, ((b - a) / length) * bars)} y={0} height={64} />
      ))}
      {Array.from({ length: bars }, (_, i) => {
        const from = Math.floor((clip.in + (i / bars) * length) * 100);
        const to = Math.max(from + 1, Math.floor((clip.in + ((i + 1) / bars) * length) * 100));
        let v = 0;
        for (let j = from; j < to && j < peaks.length; j++) v = Math.max(v, peaks[j]!);
        const h = Math.max(1, Math.sqrt(v / 255) * 60);
        return <rect key={i} className="bar" x={i + 0.15} width={0.7} y={32 - h / 2} height={h} />;
      })}
    </svg>
  );
}

export function SilenceDialog() {
  const project = useEditor((s) => s.project!);
  const [ref] = useState<ops.Ref | null>(() => {
    const state = useEditor.getState();
    const chosen = state.selection.find((r) => r.kind === 'clip' || r.kind === 'overlay' || r.kind === 'audio');
    return chosen ?? targetClips()[0] ?? null;
  });
  const [threshold, setThreshold] = useState(-35);
  const [minimum, setMinimum] = useState(0.45);
  const [padding, setPadding] = useState(0.12);
  const [ranges, setRanges] = useState<[number, number][] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const clip = ref ? (ops.findItem(project, ref) as Clip | undefined) : undefined;
  const media = clip && mediaById(clip.mediaId);
  const usable = clip && media?.hasAudio && !clip.reversed;

  useEffect(() => {
    if (!usable || !ref) return;
    let stale = false;
    const timer = setTimeout(() => {
      findSilences(ref, { threshold, minimum, padding })
        .then((r) => {
          if (stale) return;
          setRanges(r);
          setProblem(null);
        })
        .catch((e: Error) => {
          if (stale) return;
          setProblem(e.message);
          setTimeout(() => setAttempt((a) => a + 1), 1000);
        });
    }, 120);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [usable, ref, threshold, minimum, padding, attempt]);

  const saved = ranges && clip ? ranges.reduce((s, [a, b]) => s + (b - a), 0) / speedOf(clip) : 0;

  const slider = (label: string, value: number, set: (v: number) => void, min: number, max: number, step: number, shown: string) => (
    <div className="field slider">
      <label>{label}</label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} aria-label={label} />
      <span className="shown">{shown}</span>
    </div>
  );

  return (
    <Modal title="Remove silences">
      <div className="modal-body">
        {!usable ? (
          <p>{clip?.reversed ? 'This works on clips that play forwards.' : 'Select a clip with sound on the timeline first.'}</p>
        ) : (
          <>
            <p className="hint">
              {media.name} · {seconds(durationOf(clip))}. The marked parts will be cut out and the gaps closed. Undo brings them back.
            </p>
            <Strip clip={clip} ranges={ranges ?? []} />
            {slider('Quieter than', threshold, setThreshold, -60, -15, 1, `${threshold} dB`)}
            {slider('At least', minimum, setMinimum, 0.15, 2, 0.05, `${minimum.toFixed(2)} s`)}
            {slider('Keep around words', padding, setPadding, 0, 0.5, 0.01, `${padding.toFixed(2)} s`)}
            <p className="specs">{problem ?? (ranges ? (ranges.length ? `${ranges.length} quiet parts, ${seconds(saved)} shorter` : 'No silences found at these settings.') : 'Listening…')}</p>
            <button
              className="primary big"
              disabled={!ranges?.length}
              onClick={() => {
                useUi.getState().close();
                removeRanges(ref!, ranges!);
              }}
              data-testid="apply-silence"
            >
              <Scissors size={16} /> Cut them out
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}
