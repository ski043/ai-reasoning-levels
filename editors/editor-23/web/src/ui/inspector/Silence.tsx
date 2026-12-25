// Jump cuts: find the quiet parts and remove them, with a live count before applying.
import { LoaderCircle, Scissors } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.ts';
import { findItem, silentRanges, splitItem } from '../../state/ops.ts';
import { useEditor } from '../../state/store.ts';
import { soundSourceId } from '../../../../shared/audio/items.ts';
import { spokenClips } from '../library/captionText.ts';
import { clipDuration, clipEnd } from '../../../../shared/timeline.ts';
import type { AudioAnalysis, AudioClip, Clip } from '../../../../shared/types.ts';
import { Toggle } from '../common/fields.tsx';
import { Slider, secs } from '../common/Slider.tsx';
import { cutRanges, normalizeRanges, rangesLength, tightenSounds, voicesOf, withoutRanges } from '../cut.ts';
import { plural } from '../format.ts';
import { loadPref, savePref } from '../prefs.ts';

const cache = new Map<string, Promise<AudioAnalysis>>();
export function analysisOf(mediaId: string): Promise<AudioAnalysis> {
  let p = cache.get(mediaId);
  if (!p) {
    p = api.analysis(mediaId);
    p.catch(() => cache.delete(mediaId));
    cache.set(mediaId, p);
  }
  return p;
}

/** the loudest of several tracks at every 20 ms of the item's own source time */
function loudest(clip: Clip, tracks: { offset: number; rms: number[] }[]): number[] {
  const step = 0.02;
  const out: number[] = new Array(Math.max(0, Math.ceil(clip.out / step) + 1)).fill(0);
  for (const { offset, rms } of tracks) {
    const shift = Math.round(offset / step);
    for (let i = Math.max(0, Math.floor(clip.in / step)); i < out.length; i++) out[i] = Math.max(out[i], rms[i + shift] ?? 0);
  }
  return out;
}

interface Settings {
  db: number;
  pause: number;
  pad: number;
}
const DEFAULTS: Settings = { db: -38, pause: 0.5, pad: 0.1 };

export function SilencePanel({ ids, onDone }: { ids: string[]; onDone?(): void }) {
  const project = useEditor((s) => s.project)!;
  const media = useEditor((s) => s.media);
  const [settings, setSettings] = useState<Settings>(() => loadPref('silence', DEFAULTS));
  const [analyses, setAnalyses] = useState<Record<string, AudioAnalysis>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const [alsoVideo, setAlsoVideo] = useState(true);
  const canvas = useRef<HTMLCanvasElement>(null);
  const change = (p: Partial<Settings>) => {
    const next = { ...settings, ...p };
    setSettings(next);
    savePref('silence', next);
  };

  const items = ids
    .map((id) => findItem(project, id))
    .filter((f) => f && (f.kind === 'clip' || f.kind === 'overlay' || f.kind === 'audio'))
    .map((f) => {
      const clip = f!.item as Clip;
      // every track somebody speaks on: a pause is where all of them are quiet. What is
      // analysed is what is heard: a synced clip sounds like the other recording.
      const spoken = clip.extraSound ? spokenClips([clip], media) : [];
      const sources = (spoken.length ? spoken : [clip])
        .map((c) => ({ id: soundSourceId(c), offset: c.soundFrom?.offset ?? 0 }))
        .filter((x) => media[x.id]?.hasAudio);
      return { kind: f!.kind, clip, sources };
    })
    .filter((x) => x.sources.length)
    .sort((a, b) => a.clip.start - b.clip.start);
  const soundsOnly = items.length > 0 && items.every((x) => x.kind === 'audio');
  // cutting the video also cuts whatever else is heard there
  const voices = soundsOnly && !alsoVideo ? [] : voicesOf(project, media);
  const needed = [...new Set([...items.flatMap((x) => x.sources.map((s) => s.id)), ...voices.map(soundSourceId)])];

  useEffect(() => {
    let alive = true;
    setFailed(null);
    for (const id of needed) {
      analysisOf(id)
        .then((a) => alive && setAnalyses((all) => ({ ...all, [id]: a })))
        .catch((e) => alive && setFailed(e instanceof Error ? e.message : 'The sound could not be analysed.'));
    }
    return () => {
      alive = false;
    };
  }, [needed.join()]);

  const loaded = needed.every((id) => analyses[id]);
  const threshold = 10 ** (settings.db / 20);
  const perItem = loaded
    ? items.map((x) => {
      const rms = loudest(x.clip, x.sources.map((s) => ({ offset: s.offset, rms: analyses[s.id].rms })));
      // the level is in the clip's own time by now
      return { ...x, rms, ranges: silentRanges({ ...x.clip, soundFrom: null }, rms, threshold, settings.pause, settings.pad) };
    })
    : [];
  const talking = loaded
    ? voices.flatMap((v) => withoutRanges([{ start: v.start, end: clipEnd(v) }], silentRanges(v, analyses[soundSourceId(v)].rms, threshold, settings.pause, settings.pad)))
    : [];
  const ranges = normalizeRanges(project, withoutRanges(perItem.flatMap((x) => x.ranges), talking));

  // the level over time, with everything that would be cut marked red
  useEffect(() => {
    const c = canvas.current;
    if (!c || !loaded || !items.length) return;
    const W = 480, H = 80;
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d')!;
    const total = items.reduce((s, x) => s + clipDuration(x.clip), 0) || 1;
    let left = 0;
    for (const x of perItem) {
      const width = (clipDuration(x.clip) / total) * W;
      const rms = x.rms;
      const head = x.clip.in;
      for (let px = 0; px < Math.floor(width); px++) {
        const a = Math.floor((head + (px / width) * (x.clip.out - x.clip.in)) / 0.02);
        const b = Math.max(a + 1, Math.floor((head + ((px + 1) / width) * (x.clip.out - x.clip.in)) / 0.02));
        let peak = 0;
        for (let i = a; i < b && i < rms.length; i++) peak = Math.max(peak, rms[i] ?? 0);
        const level = peak > 0 ? Math.max(0, Math.min(1, 1 + (20 * Math.log10(peak)) / 60)) : 0;
        const t = x.clip.start + (px / width) * clipDuration(x.clip);
        const cut = (soundsOnly && !alsoVideo ? x.ranges : ranges).some((r) => t >= r.start && t < r.end);
        if (cut) {
          ctx.fillStyle = 'rgba(255,77,94,0.22)';
          ctx.fillRect(left + px, 0, 1, H);
        }
        ctx.fillStyle = cut ? '#ff4d5e' : '#3ecf8e';
        const h = Math.max(1, level * (H - 8));
        ctx.fillRect(left + px, (H - h) / 2, 1, h);
      }
      left += width;
    }
    const y = Math.max(0, Math.min(1, 1 + settings.db / 60)) * (H - 8);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(0, (H - y) / 2, W, 1);
    ctx.fillRect(0, (H + y) / 2, W, 1);
  });

  if (!items.length) return <p className="hint">There is no sound here to analyse.</p>;

  const apply = () => {
    const { apply, toast, media, select } = useEditor.getState();
    if (!soundsOnly && project.tracks?.main?.locked) return toast('The main track is locked.');
    const seconds = rangesLength(ranges);
    if (soundsOnly && !alsoVideo) {
      apply('Cut silences', (d) => tightenSounds(d, media, perItem.map((x) => ({ id: x.clip.id, ranges: x.ranges }))));
    } else {
      apply('Cut silences', (d) => {
        // sounds that are not marked as voice are cut along explicitly
        for (const x of items.filter((x) => x.kind === 'audio' && (x.clip as AudioClip).role !== 'voice')) {
          for (const r of [...ranges].reverse()) {
            for (const at of [r.end, r.start]) {
              const sound = d.audio.find((a) => a.id === x.clip.id);
              if (sound && at > sound.start + 1e-4 && at < clipEnd(sound) - 1e-4) splitItem(d, media, sound.id, at);
            }
          }
        }
        cutRanges(d, media, ranges);
      });
    }
    select([]);
    toast(`Cut ${plural(ranges.length, 'pause')}: ${seconds.toFixed(1)} s shorter.`, 'success');
    onDone?.();
  };

  return (
    <div className="silence">
      {!loaded ? (
        <p className="hint">
          {failed ? (
            failed
          ) : (
            <>
              <LoaderCircle size={13} className="spin" /> Listening…
            </>
          )}
        </p>
      ) : (
        <canvas ref={canvas} className="silence-wave" role="img" aria-label="Loudness with the parts to cut marked" />
      )}
      <Slider label="Quieter than" value={settings.db} min={-60} max={-18} step={1} def={DEFAULTS.db} onChange={(db) => change({ db })} format={(v) => `${v} dB`} />
      <Slider label="Pauses over" value={settings.pause} min={0.2} max={2} step={0.05} def={DEFAULTS.pause} onChange={(pause) => change({ pause })} {...secs} />
      <Slider label="Keep around" value={settings.pad} min={0} max={0.5} step={0.01} def={DEFAULTS.pad} onChange={(pad) => change({ pad })} tip="Breathing room left before and after speech" {...secs} />
      {soundsOnly && <Toggle label="Cut the video at the same places" checked={alsoVideo} onChange={setAlsoVideo} tip="Off: only the sound is shortened and the video stays" />}
      <p className="silence-count" aria-live="polite">
        {loaded ? (ranges.length ? `${plural(ranges.length, 'pause')} · ${rangesLength(ranges).toFixed(1)} s would be removed` : 'No pauses found with these settings') : ' '}
      </p>
      <button className="btn wide-button" disabled={!ranges.length} onClick={apply}>
        <Scissors size={13} /> Cut silences
      </button>
    </div>
  );
}
