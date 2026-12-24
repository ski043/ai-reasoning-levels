import { ChevronLeft, ChevronRight, Paintbrush, Unlink } from 'lucide-react';
import type { Clip } from '../../../shared/model/types.ts';
import { heardOf } from '../../../shared/timeline/clip.ts';
import { cameraName, choices, partsOf, soundsOf } from '../edit/cameras.ts';
import { cx } from '../lib/util.ts';
import { likeThisEverywhere, nudgeCamera, separate, setSceneSound, showCamera } from '../state/cameras.ts';
import { mediaOf, useEditor } from '../state/editor.ts';
import { Button, IconButton, Row, Section } from '../ui/kit.tsx';
import { Select, useEntries, useFirst } from './parts.tsx';

/** The recordings of a scene: which one is seen, which one is heard, and whether they are in step. */

function Nudge({ clip, mediaId, name }: { clip: Clip; mediaId: string; name: string }) {
  return (
    <>
      <IconButton small label={`${name} one picture earlier`} onClick={() => nudgeCamera(clip, mediaId, 1)}><ChevronLeft size={14} /></IconButton>
      <IconButton small label={`${name} one picture later`} onClick={() => nudgeCamera(clip, mediaId, -1)}><ChevronRight size={14} /></IconButton>
    </>
  );
}

export function CamerasBox() {
  const entries = useEntries();
  const c = useFirst<Clip>();
  const p = useEditor((s) => s.doc);
  const cameras = choices(entries[0], mediaOf);
  if (cameras.length === 0 || entries.some((e) => choices(e, mediaOf).length !== cameras.length)) return null;
  const others = partsOf(p, c).filter((o) => o.id !== c.id && (o.item as Clip).mediaId === c.mediaId).length;
  return (
    <Section title="Cameras" id="cameras">
      <ol className="takes">
        {cameras.map((t, i) => {
          const name = cameraName(mediaOf(t.mediaId));
          const on = entries.every((e) => (e.item as Clip).mediaId === t.mediaId);
          return (
            <li key={t.mediaId} className={cx(on && 'on')}>
              <button type="button" aria-pressed={on} data-tip={on ? undefined : 'Show this camera for the whole clip'} onClick={() => { if (!on) showCamera(i + 1, true, entries); }}><b>{i + 1}</b><span className="cutoff">{name}</span></button>
              <Nudge clip={c} mediaId={t.mediaId} name={name} />
            </li>
          );
        })}
      </ol>
      <p className="hint">The arrows move a camera by one picture, if it is not quite in step.</p>
      {entries.length === 1 && others > 0 && <Button small wide data-tip="Colours, crop, size and effects" onClick={() => likeThisEverywhere(c.id)}><Paintbrush size={14} />{others === 1 ? 'Same look for the other part of this camera' : `Same look for the ${others} other parts of this camera`}</Button>}
      <Button small wide data-tip="The other cameras are forgotten. Everything looks and sounds as before." onClick={() => separate(c)}><Unlink size={14} />Make ordinary clips of the scene</Button>
    </Section>
  );
}

/** Which of several recordings is heard, for example that of a microphone. */
export function RecordingBox() {
  const entries = useEntries();
  const c = useFirst<Clip>();
  const all = soundsOf(c, mediaOf);
  if (entries.length !== 1 || all.length < 2) return null;
  const heard = heardOf(c).mediaId;
  const name = cameraName(mediaOf(heard));
  return (
    <Section title="Recording" id="recording">
      <Select label="Heard from" tip="Counts for the whole scene" value={heard} options={all.map((t) => ({ id: t.mediaId, label: cameraName(mediaOf(t.mediaId)) }))} onChange={(id) => setSceneSound(c, id)} />
      {heard !== c.mediaId && <Row label="In step" tip="If the sound does not quite fit to the lips"><Nudge clip={c} mediaId={heard} name={name} /></Row>}
    </Section>
  );
}
