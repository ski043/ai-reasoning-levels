import { useEffect, useMemo, useRef, useState } from 'react';
import type { AudioItem, Clip } from '../../../shared/model/types.ts';
import { clipLength, heardOf, localTimeOf } from '../../../shared/timeline/clip.ts';
import { formatDuration } from '../../../shared/timeline/time.ts';
import { entryOf } from '../edit/model.ts';
import * as ops from '../edit/ops.ts';
import { findSilence, guessLevel, type SilenceOptions } from '../edit/silence.ts';
import { SOFTEN, softenCuts } from '../state/actions.ts';
import { closeDialog, edit, mediaOf, mode, toast, useEditor } from '../state/editor.ts';
import { waveOf, WAVE_RATE } from '../timeline/pictures.ts';
import { Button, Param, Sheet, Spinner } from '../ui/kit.tsx';

/** Cuts the pauses out of a recording. */

export function SilenceSheet({ id }: { id: string }) {
  const entry = useEditor((s) => entryOf(s.doc, id));
  const clip = entry && heardOf(entry.item as Clip | AudioItem);
  const media = clip && mediaOf(clip.mediaId);
  const [version, redraw] = useState(0);
  const [o, setO] = useState<SilenceOptions | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const wave = media?.hasAudio ? waveOf(media, !!clip?.audio?.denoise) : null;
  // The clip and its media stay the same while the window is open.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => wave?.listen(() => redraw((n) => n + 1)), []);
  const enough = !!wave && !!clip && (wave.done || wave.count >= clip.out * WAVE_RATE);
  const loudness = wave && { data: wave.data, count: wave.count, rate: WAVE_RATE };
  useEffect(() => { if (enough && !o) setO({ level: guessLevel(loudness!, clip!.in, clip!.out), shortest: 0.6, keep: 0.12 }); }, [enough]); // eslint-disable-line react-hooks/exhaustive-deps
  const quiet = useMemo(() => (o && enough ? findSilence(loudness!, clip!.in, clip!.out, o) : []), [o, enough]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = canvas.current;
    if (!el || !wave || !clip) return;
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = el;
    el.width = w * ratio;
    el.height = h * ratio;
    const g = el.getContext('2d')!;
    g.scale(ratio, ratio);
    const span = clip.out - clip.in;
    const x = (t: number) => ((t - clip.in) / span) * w;
    const inside = (t: number) => quiet.some((r) => t >= r.from && t < r.to);
    for (let px = 0; px < w; px++) {
      const a = Math.floor((clip.in + (px / w) * span) * WAVE_RATE);
      const b = Math.max(a + 1, Math.floor((clip.in + ((px + 1) / w) * span) * WAVE_RATE));
      let top = 0;
      for (let i = a; i < Math.min(b, wave.count); i++) top = Math.max(top, wave.data[i * 2]);
      const height = Math.max(1, (top / 255) * (h - 8));
      g.fillStyle = inside(clip.in + ((px + 0.5) / w) * span) ? '#4a5058' : '#62d18c';
      g.fillRect(px, (h - height) / 2, 1, height);
    }
    g.fillStyle = 'rgba(255, 117, 102, .17)';
    for (const r of quiet) g.fillRect(x(r.from), 0, Math.max(1, x(r.to) - x(r.from)), h);
  }, [quiet, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!entry || !clip || !media || !wave) return <Sheet title="Cut out silent parts" onClose={closeDialog}><div className="empty">This clip has no sound.</div></Sheet>;
  const on = quiet.map((r) => { const a = entry.start + localTimeOf(clip, r.from); const b = entry.start + localTimeOf(clip, r.to); return { from: Math.min(a, b), to: Math.max(a, b) }; });
  const total = on.reduce((sum, r) => sum + r.to - r.from, 0);
  const seen = mediaOf((entry.item as Clip).mediaId);
  const cut = () => {
    const done = edit(on.length === 1 ? 'Cut out a pause' : `Cut out ${on.length} pauses`, (p) => (entry.list === 'clips' ? ops.removeRanges(p, on, mode()) : ops.removeParts(p, id, on)), { select: [] });
    closeDialog();
    if (done) toast(`${on.length} ${on.length === 1 ? 'pause was' : 'pauses were'} cut out. That is ${formatDuration(total)} shorter.`, 'good', entry.list === 'clips' && seen?.type === 'video' ? { label: SOFTEN, run: () => softenCuts(seen.id) } : undefined);
  };
  const change = (part: Partial<SilenceOptions>) => setO((x) => x && { ...x, ...part });
  return (
    <Sheet title="Cut out silent parts" width={720} className="silence" onClose={closeDialog}
      footer={<><span className="quiet grow">{!o ? '' : on.length === 0 ? 'No pause is long enough.' : `${on.length} ${on.length === 1 ? 'pause' : 'pauses'}, ${formatDuration(total)} of ${formatDuration(clipLength(clip))}`}</span><Button onClick={closeDialog}>Cancel</Button><Button kind="main" disabled={on.length === 0} onClick={cut}>{on.length > 0 ? `Cut out ${on.length}` : 'Cut out'}</Button></>}>
      <div className="silencewave"><canvas ref={canvas} />{!o && <div className="over"><Spinner />Listening…</div>}</div>
      {o && (
        <div className="silenceparams">
          <Param label="Quieter than" value={o.level} base={guessLevel(loudness!, clip.in, clip.out)} min={-70} max={-10} step={1} digits={0} unit="dB" onChange={(level) => change({ level })} />
          <Param label="Longer than" value={o.shortest} base={0.6} min={0.2} max={3} step={0.05} digits={2} unit="s" onChange={(shortest) => change({ shortest })} />
          <Param label="Leave around words" value={o.keep} base={0.12} min={0} max={0.5} step={0.01} digits={2} unit="s" onChange={(keep) => change({ keep })} />
          <p className="quiet">{entry.list === 'clips' ? 'What is marked red is cut out of all tracks together, so titles and sounds stay in place. Music goes on without a cut.' : 'What is marked red is cut out of this sound only. The parts that are left move together.'}</p>
        </div>
      )}
    </Sheet>
  );
}
