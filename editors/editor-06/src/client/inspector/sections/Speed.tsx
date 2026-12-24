// How fast videos and sounds run, and how long that makes them.
import { useState } from 'react';
import { averageSpeed, frameToTime, hasCurve, rateValue, speedRange, timeToFrame } from '@shared/timing';
import type { AnyItem, Clip, Project } from '@shared/types';
import { freezeHere } from '../../edit/actions';
import { useCommand } from '../../edit/commands';
import { findItem, itemDuration, MAX_SPEED, MIN_SPEED, setAverageSpeed, setProps, setSpeed, toggleReverse } from '../../edit/ops';
import { setSmooth } from '../../edit/speed-actions';
import { commit, useEditor } from '../../state/store';
import { PERCENT_FROM } from '../../timeline/facts';
import { Button, Row, Section, SliderField, Switch, TimecodeField } from '../../ui';
import { gesture, MIXED, prop, sharedValue, steady, useLens, useScope, useShared } from '../model/shared';
import { Chips } from '../parts/Chips';
import { Actions, Note } from '../parts/rows';
import { CurveEditor, ShapeTiles, speedText } from './SpeedCurve';

const KEEP_PITCH = prop('keepPitch', true);
const PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4, 8, 16].map((v) => ({ id: String(v), name: `${v}×` }));
const reversed = (item: AnyItem) => !!(item as Clip).reverse;
const pace = (item: AnyItem) => { const { speed, speedCurve } = item as Clip; return { speed, speedCurve }; };

/** The picture of a clip that is selected together with its detached sound. Both change as one, and only the picture has all of the curve. */
function pictureOf(p: Project | null, ids: readonly string[]): Clip | null {
  const items = ids.map((id) => p && findItem(p, id)).filter((x) => !!x), picture = items.find((x) => x.kind !== 'audio')?.item as Clip | undefined;
  return picture?.group && items.length > 1 && items.every((x) => x.item === picture || (x.kind === 'audio' && x.item.group === picture.group && (x.item as Clip).mediaId === picture.mediaId)) ? picture : null;
}
/** The item whose speed is shown: the only one, the picture among linked ones, or any of several that run alike. null when they do not. */
function shownItem(p: Project | null, ids: readonly string[]): Clip | null {
  return pictureOf(p, ids) ?? (p && sharedValue(p, ids, pace) !== MIXED ? (findItem(p, ids[0])?.item as Clip | undefined) ?? null : null);
}

export function SpeedPart({ sound, video, one }: { sound: boolean; video: boolean; one: boolean }) {
  const { ids } = useScope(), list = [...ids], item = useEditor((s) => shownItem(steady(s), ids)), curved = !!item && hasCurve(item), now = item && averageSpeed(item);
  const backwards = useShared(reversed), pitch = useLens(KEEP_PITCH, 'pitch');
  const set = (v: number) => { commit('Change speed', (p, ctx) => setSpeed(p, ctx, list, v)); };
  const turn = (on: boolean) => { commit(on ? 'Play in reverse' : 'Play forwards', (p, ctx) => toggleReverse(p, ctx, list.filter((id) => { const x = findItem(p, id); return x && reversed(x.item) !== on; }))); };
  const smooth = useEditor((s) => ids.some((id) => { const x = s.project && findItem(s.project, id); return (x?.item as Clip | undefined)?.slowMotion === 'blend'; }));
  const changed = now !== 1 || curved || backwards !== false || pitch.changed || smooth;
  const reset = () => { commit('Reset speed', (p, ctx) => {
    const back = list.filter((id) => { const x = findItem(p, id); return x && reversed(x.item); });
    return setProps(setSpeed(toggleReverse(p, ctx, back), ctx, list, 1), list, { slowMotion: undefined, keepPitch: undefined });
  }); };
  return (
    <Section id="inspector.speed" title="Speed" changed={changed} onReset={reset}>
      <Chips label="Speed" columns={5} choices={PRESETS} value={now === null || curved ? null : String(now)} onPick={(id) => set(Number(id))} />
      <SliderField
        label={curved ? 'Average' : 'Speed'} value={now} min={MIN_SPEED} max={MAX_SPEED} curve="log" step={0.01} precision={2} unit="×" percentFrom={PERCENT_FROM} origin={1} defaultValue={1} snaps={[0.5, 1, 2, 4, 8]}
        {...gesture<number>('Change speed', (p, v, ctx) => setAverageSpeed(p, ctx, list, v))}
      />
      <ResultRow />
      <ShapeTiles ids={ids} points={item ? item.speedCurve : null} />
      {item ? <CurveEditor key={item.id} ids={ids} item={item} /> : <Note>These clips run at different speeds. A shape gives all of them the same curve.</Note>}
      {video && <SmoothRow item={item} on={smooth} />}
      <Row label="Reverse" changed={backwards !== false} onReset={() => turn(false)}><Switch checked={backwards === true} onChange={turn} /></Row>
      {sound && (
        <Row label="Keep pitch" changed={pitch.changed} onReset={pitch.reset} hint="On: voices sound natural at another speed. Off: they get higher when faster and deeper when slower, like on a tape.">
          <Switch checked={pitch.value === true} onChange={pitch.put} />
        </Row>
      )}
      {video && one && <FreezeRow />}
    </Section>
  );
}

/** The length on the timeline. Typing another one changes the speed, not what is seen. */
function ResultRow() {
  const { ids } = useScope(), fps = useEditor((s) => s.project?.fps ?? 30), picture = useEditor((s) => pictureOf(steady(s), ids)), shared = useShared(itemDuration);
  const targets = picture ? [picture.id] : ids, length = picture ? itemDuration(picture) : shared;
  if (length === MIXED) return null;
  const fit = (frames: number) => {
    const wanted = frameToTime(Math.max(1, frames), fps);
    commit('Change speed to fit', (p, ctx) => targets.reduce((q, id) => { const it = findItem(q, id)?.item as Clip | undefined; return it ? setAverageSpeed(q, ctx, [id], (it.out - it.in) / wanted) : q; }, p));
  };
  return (
    <Row label="Becomes" hint="How long it lasts at this speed. Type a length to get the speed that fits.">
      <TimecodeField size="s" label="Length at this speed" frame={timeToFrame(length, fps)} fps={fps} onCommit={fit} />
    </Row>
  );
}

function SmoothRow({ item, on }: { item: Clip | null; on: boolean }) {
  const { ids } = useScope(), fps = useEditor((s) => s.project?.fps ?? 30), own = useEditor((s) => (item ? s.media[item.mediaId]?.fps : null));
  const turn = (next: boolean) => setSmooth(ids, next);
  // Slower than this, pictures of the file would be repeated.
  const limit = own ? rateValue(fps) / rateValue(own) : null;
  const why = !on || !item ? null : item.reverse ? 'It has no effect while the clip plays in reverse.'
    : limit && speedRange(item)[0] > limit * 0.999 ? `It has no effect at this speed. This video has enough pictures down to ${speedText(limit)}.` : null;
  return (
    <>
      <Row label="Smooth slow" changed={on} onReset={() => turn(false)} hint="Smooth slow motion mixes neighbouring pictures where the video runs so slowly that they would be repeated. Fast movement can look doubled.">
        <Switch label="Smooth slow motion" checked={on} onChange={turn} />
      </Row>
      {why && <Note>{why}</Note>}
    </>
  );
}

/** The server makes the picture, which can take a moment. */
function FreezeRow() {
  const { icon, enabled } = useCommand('freeze'), [busy, setBusy] = useState(false);
  const freeze = () => { setBusy(true); void freezeHere().finally(() => setBusy(false)); };
  return (
    <Actions>
      <Button size="s" icon={icon} busy={busy} disabled={!enabled} title={enabled ? 'Holds the picture under the playhead for 2 seconds' : 'Move the playhead over the clip first'} onClick={freeze}>Freeze frame at playhead</Button>
    </Actions>
  );
}
