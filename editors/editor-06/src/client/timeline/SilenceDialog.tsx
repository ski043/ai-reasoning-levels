import { useEffect, useMemo, useRef, useState } from 'react';
import type { Range } from '@shared/audio';
import type { Clip } from '@shared/types';
import { NAMES, plural } from '../app/words';
import { findItem, findItems, removeSilences, type Placed } from '../edit/ops';
import { commit, getProject, useEditor } from '../state/store';
import { Button, Dialog, EmptyState, ProgressRing, SliderField } from '../ui';
import { itemColors, plainColor } from './colors';
import { lengthOf, lookOf } from './facts';
import { levelBetween, loadWaveform, type Waveform } from './peaks';
import { cutLength, partOf, silencesIn, thresholdFor, type SilenceSettings } from './silence';
import { withSound } from './sound-tools';
import { lasting } from './text';
import css from './Dialogs.module.css';

interface Source { x: Placed; wave: Waveform }

/** The item it was opened for and what is selected with it; a clip and its detached sound count once. */
function sourcesOf(id: string): Placed[] {
  const p = getProject();
  if (!p) return [];
  const { ids } = useEditor.getState().selection, items = ids.includes(id) ? findItems(p, ids) : [findItem(p, id)].filter((x) => x !== undefined);
  const groups = new Set<string>();
  return withSound(items).filter((x) => { const g = x.item.group; if (g && groups.has(g)) return false; if (g) groups.add(g); return true; }).sort((a, b) => a.start - b.start);
}

export function SilenceDialog({ id, onClose }: { id: string; onClose(): void }) {
  const items = useMemo(() => sourcesOf(id), [id]);
  const [sources, setSources] = useState<Source[] | null>(null), [failed, setFailed] = useState(false);
  const [settings, setSettings] = useState<SilenceSettings>({ threshold: -38, minimum: 0.5, padding: 0.1 });
  const suggested = useRef(-38), button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    let gone = false;
    void Promise.all(items.map(async (x) => ({ x, wave: await loadWaveform((x.item as Clip).mediaId) }))).then((all) => {
      const ready = all.filter((s): s is Source => !!s.wave);
      if (gone) return;
      if (!ready.length) { setFailed(true); return; }
      suggested.current = thresholdFor(ready.map((s) => partOf(s.x.item as Clip, s.wave.raw)));
      setSettings((s) => ({ ...s, threshold: suggested.current }));
      setSources(ready);
    });
    return () => { gone = true; };
  }, [items]);

  const found = useMemo(() => (sources ?? []).map((s) => ({ ...s, ranges: silencesIn(s.x.item as Clip, s.wave.raw, settings) })), [sources, settings]);
  const count = found.reduce((n, f) => n + f.ranges.length, 0), before = found.reduce((n, f) => n + lengthOf(f.x.item), 0);
  const gone = found.reduce((n, f) => n + cutLength(f.x.item as Clip, f.ranges), 0), all = !!sources && before - gone < 0.2;
  const set = (patch: Partial<SilenceSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const apply = () => {
    commit(NAMES.pauses, (p, ctx) => found.reduce<{ project: typeof p; select: string[] }>((r, f) => {
      if (!f.ranges.length) return r;
      const next = removeSilences(r.project, ctx, f.x.id, f.ranges);
      return { project: next.project, select: [...r.select, ...next.select] };
    }, { project: p, select: [] }));
    onClose();
  };
  return (
    <Dialog
      open initialFocus={button} onOpenChange={(open) => { if (!open) onClose(); }} title={NAMES.pauses}
      description="Cuts pauses out of speech and closes the gaps. You can undo it in one step."
      footer={<><Button size="l" variant="secondary" onClick={onClose}>Cancel</Button><Button ref={button} size="l" variant="primary" disabled={!count || all} onClick={apply}>{count ? `Remove ${plural(count, 'pause')}` : NAMES.pauses}</Button></>}
    >
      {failed
        ? <EmptyState title="The sound is not ready yet" detail="Rushes is still preparing this file. Try again in a moment." />
        : !sources ? <div className={css.wait}><ProgressRing value={null} label="Loading the sound" /></div> : (
          <div className={css.silence}>
            <Pauses found={found} threshold={settings.threshold} />
            <p className={css.result} role="status">
              {all ? 'Everything here is quieter than this. Lower the first value.' : count
                ? <><strong>{plural(count, 'pause')}</strong>, {lasting(gone)} in total. {lasting(before)} become {lasting(before - gone)}.</>
                : 'No pauses found. Raise the first value or allow shorter pauses.'}
            </p>
            <SliderField label="Quieter than" unit="dB" min={-60} max={-10} step={1} value={settings.threshold} defaultValue={suggested.current} hint="Everything below this counts as a pause. It is the line in the picture." onChange={(threshold) => set({ threshold })} />
            <SliderField label="Longer than" unit="s" min={0.1} max={3} step={0.05} value={settings.minimum} defaultValue={0.5} hint="Shorter pauses stay, so speech keeps its rhythm." onChange={(minimum) => set({ minimum })} />
            <SliderField label="Leave" unit="s" min={0} max={1} step={0.02} value={settings.padding * 2} defaultValue={0.2} hint="What is left of each pause, half of it on either side." onChange={(leave) => set({ padding: leave / 2 })} />
          </div>
        )}
    </Dialog>
  );
}

const HEIGHT = 96;
/** The waveform with everything that goes struck out, and a line for the threshold. */
function Pauses({ found, threshold }: { found: (Source & { ranges: Range[] })[]; threshold: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current!, width = el.clientWidth, scale = devicePixelRatio || 1, c = (el.width = width * scale, el.height = HEIGHT * scale, el.getContext('2d')!);
    c.scale(scale, scale);
    const total = found.reduce((n, f) => n + (f.x.item as Clip).out - (f.x.item as Clip).in, 0), pps = width / total, level: [number, number] = [0, 0];
    const height = (v: number) => Math.min(1, v) ** 0.5 * (HEIGHT - 4), shade = plainColor('color-mix(in srgb, var(--danger) 26%, transparent)'), quiet = plainColor('var(--ink-off)');
    let left = 0;
    for (const f of found) {
      const it = f.x.item as Clip, w = (it.out - it.in) * pps, { wave } = itemColors(lookOf(it, f.x.kind));
      let i = 0;
      for (let x = 0; x < w; x += 1) {
        const t = it.in + x / pps;
        while (f.ranges[i] && f.ranges[i].end < t) i++;
        const goes = f.ranges[i] && f.ranges[i].start <= t;
        levelBetween(f.wave, t, t + 1 / pps, level);
        if (goes) { c.fillStyle = shade; c.fillRect(left + x, 0, 1, HEIGHT); }
        c.fillStyle = goes ? quiet : wave;
        c.fillRect(left + x, HEIGHT - height(level[1]), 1, height(level[1]));
      }
      left += w;
    }
    const y = Math.round(HEIGHT - height(10 ** (threshold / 20))) + 0.5;
    c.strokeStyle = plainColor('var(--ink)');
    c.setLineDash([4, 3]);
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(width, y);
    c.stroke();
  }, [found, threshold]);
  return <canvas ref={canvas} className={css.pauses} role="img" aria-label="Waveform with the pauses that will be cut" />;
}
