// The transition between two clips, shown with these very clips.
import { ArrowRightLeft, Play, Trash2 } from 'lucide-react';
import { useMemo } from 'react';
import { TRANSITIONS } from '@shared/render';
import { compileProject, itemEnd, transitionLength } from '@shared/timing';
import type { Clip, Project, Transition } from '@shared/types';
import { cutClipIds, setTransition } from '../../edit/ops';
import { playAround } from '../../library/common/watch';
import { bestPart } from '../../library/live/scenes';
import { commit, getProject, useEditor } from '../../state/store';
import { Button, Section, SliderField } from '../../ui';
import { gesture } from '../model/shared';
import { LiveTiles, type Choice } from '../parts/LiveTiles';
import { ParamRows } from '../parts/ParamRows';
import { Actions, Block, Note } from '../parts/rows';
import { TILE_FPS, tileProject } from '../stills/draw';
import { useCalmProject } from '../stills/hooks';
import { pictureFor, usePictureId, type PictureId } from '../stills/pictures';

const infoOf = (type: string) => TRANSITIONS.find((t) => t.id === type);
/** The clip that ends where this one starts. */
const before = (p: Project, clip: Clip): Clip | undefined => p.clips.find((c) => c.id !== clip.id && !c.disabled && Math.abs(itemEnd(c) - clip.start) < 0.5 / p.fps);

/** Plays the transition with a little of both clips. */
function playCut(clipId: string): void {
  const p = getProject(), w = p && compileProject(p).transitions.find((t) => t.to.id === clipId);
  if (w) playAround(w.f0 / p.fps - 0.6, w.f1 / p.fps + 0.6);
}

/** Seconds of each clip in a tile. */
const EACH = 1;
function sceneFor(p: Project, pair: { from?: Clip; to: Clip; a: PictureId | null; b: PictureId }, t: Transition) {
  const { from, to, a, b } = pair, start = from && a ? EACH : 0;
  const [second] = tileProject(p, { ...to, keyframes: undefined, animIn: undefined, animOut: undefined } as Clip, b, EACH).clips;
  const base = tileProject(p, { ...(from ?? to), keyframes: undefined, animIn: undefined, animOut: undefined } as Clip, a ?? b, EACH);
  const transition = { ...t, duration: Math.min(t.duration, EACH * 0.9) };
  const clips = [...(start ? base.clips.map((c) => ({ ...c, id: 'from' })) : []), { ...second, id: 'to', start, transition }];
  // The middle of a dip is one colour only. Coming from black, there is something to see after it instead of before.
  const best = start ? start + transition.duration * (bestPart(t.type) - 0.5) : transition.duration * (1 - bestPart(t.type));
  return { project: { ...base, clips }, frame: Math.round(best * TILE_FPS), play: { from: start ? Math.round(0.25 * TILE_FPS) : 0, to: Math.round((start + EACH * 0.75) * TILE_FPS) } };
}

export function TransitionPanel({ clipId }: { clipId: string }) {
  const project = useEditor((s) => s.project), calm = useCalmProject(), media = useEditor((s) => s.media);
  const clip = project?.clips.find((c) => c.id === clipId), still = calm?.clips.find((c) => c.id === clipId), from = calm && still ? before(calm, still) : undefined;
  const cuts = useEditor((s) => (s.project ? cutClipIds(s.project).length : 0));
  const a = usePictureId(from && still ? pictureFor(from, media[from.mediaId], still.start - 0.6) : null), b = usePictureId(still ? pictureFor(still, media[still.mediaId], still.start + 0.6) : null);
  const now = clip?.transition;
  const look = JSON.stringify([from, still && { ...still, transition: null }, now?.params, a, b]);
  const choices = useMemo<Choice[]>(() => TRANSITIONS.map((t) => ({
    id: t.id, name: t.name, category: t.category,
    scene: calm && still && b ? sceneFor(calm, { from, to: still, a, b }, { type: t.id, duration: t.duration, ...(t.id === now?.type && now.params ? { params: now.params } : {}) }) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [look, now?.type]);
  if (!project || !clip || !now) return null;

  const info = infoOf(now.type), longest = Math.max(0.1, transitionLength({ type: '', duration: Infinity }, before(project, clip) ?? null, clip));
  const put = (label: string, t: Transition) => { commit(label, (p) => setTransition(p, [clipId], t)); };
  return (
    <>
      <Actions top><Button size="s" icon={Play} onClick={() => playCut(clipId)}>Play the cut</Button></Actions>
      <Section id="inspector.transition" title="Kind">
        <LiveTiles
          id="transitions" label="Transitions" many="transitions" few={9} choices={choices} value={now.type}
          onPick={(id) => { const next = infoOf(id)!; if (id !== now.type) put(`Transition: ${next.name}`, { type: id, duration: now.duration }); playCut(clipId); }}
        />
      </Section>
      <Section id="inspector.transition-settings" title="Settings" changed={!!now.params || Math.abs(now.duration - (info?.duration ?? now.duration)) > 0.04} onReset={() => put('Reset transition', { type: now.type, duration: info?.duration ?? now.duration })}>
        <SliderField
          label="Length" value={now.duration} min={0.1} max={Math.min(4, longest)} typedMax={longest} step={0.05} precision={2} unit="s" defaultValue={Math.min(longest, info?.duration ?? 0.8)}
          {...gesture<number>('Change transition length', (p, v) => setTransition(p, [clipId], { ...now, duration: v }))}
        />
        {info && <ParamRows defs={info.params} params={now.params} bind={(d) => gesture<number | string>('Change transition', (p, v) => setTransition(p, [clipId], { ...now, params: { ...now.params, [d.key]: v } }))} />}
        {longest < 0.35 && <Note>The clips beside this cut are short, so the transition is too.</Note>}
      </Section>
      <Block>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--s-15)', paddingTop: 'var(--s-2)' }}>
          {cuts > 1 && <Button size="s" wide icon={ArrowRightLeft} onClick={() => { commit('Transition at every cut', (p) => setTransition(p, 'all', now)); }}>{`Use at all ${cuts} cuts`}</Button>}
          <Button size="s" wide icon={Trash2} onClick={() => { commit('Remove transition', (p) => setTransition(p, [clipId], null)); }}>Remove transition</Button>
        </div>
      </Block>
    </>
  );
}
