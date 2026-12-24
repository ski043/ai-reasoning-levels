import { useEffect } from 'react';
import { BookmarkPlus, Check, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Saved, SavedKind } from '../../../shared/model/types.ts';
import { mediaOf as filesOf } from '../../../shared/model/schema.ts';
import { entries, isSound, isUpper, laneOf, type Row } from '../edit/model.ts';
import { placeDesign, withLook } from '../edit/saved.ts';
import { mediaOf, mode, useEditorShallow } from '../state/editor.ts';
import { deleteSaved, loadSaved, renameSaved, saveDesign, useDesign, useLook } from '../state/saved.ts';
import { sameNames, type Incoming } from '../timeline/gestures.ts';
import type { MenuItem } from '../ui/float.tsx';
import { Button } from '../ui/kit.tsx';
import { dragOnto, dragOut } from './drag.tsx';
import { Group, sceneClip, SceneCard, sceneProject } from './scene.tsx';

/** What people saved for all of their projects, as cards in the panels. */

export function useSaved(kind: SavedKind, find = ''): Saved[] {
  const words = find.trim().toLowerCase();
  // Another window may have saved something in the meantime.
  useEffect(() => { void loadSaved().catch(() => undefined); }, []);
  return useEditorShallow((s) => s.saved.filter((x) => x.kind === kind && (!words || x.name.toLowerCase().includes(words))));
}

export const savedMenu = (saved: Saved, use: () => void): MenuItem[] => [
  saved.kind === 'design' ? { label: 'Add at the playhead', icon: <Plus size={14} />, run: use } : { label: 'Use', icon: <Check size={14} />, run: use },
  { label: 'Rename…', icon: <Pencil size={14} />, run: () => renameSaved(saved) },
  '-',
  { label: 'Delete…', icon: <Trash2 size={14} />, bad: true, run: () => deleteSaved(saved) },
];

const lengthOf = (saved: Saved): number => entries({ ...saved.project, id: '', version: 0 }).reduce((end, e) => Math.max(end, e.end), 0);

function incomingDesign(saved: Saved): Incoming {
  const p = saved.project;
  const rows = p.clips.length > 0 ? 'main' : p.audio.length > 0 && [p.titles, p.overlays, p.shapes, p.adjustments].every((l) => !l?.length) ? 'sound' : 'upper';
  return {
    label: `Add “${saved.name}”`, length: lengthOf(saved),
    allowed: (row) => (rows === 'main' ? row === 'main' : rows === 'sound' ? row === 'new-a' || isSound(row as Row) : row === 'main' || row === 'new-v' || isUpper(row as Row)),
    put: sameNames((q, { row, time }) => placeDesign(q, p, mediaOf, { time, lane: row !== 'new-v' && row !== 'new-a' && row !== 'main' ? laneOf(row) : 1 }, mode())),
  };
}

const designScene = (saved: Saved, length: number) => () => {
  const empty = sceneProject(saved.project.clips.length > 0 ? {} : { clips: [sceneClip('@a', { out: length, color: { exposure: -0.28, saturation: -0.35 } })] });
  return placeDesign(empty, saved.project, mediaOf, { time: 0 }, { magnet: false, link: false }).project;
};

/** Titles, logos, whole openers: whatever was selected when it was saved. */
export function YourDesigns({ find }: { find: string }) {
  const designs = useSaved('design', find);
  const chosen = useEditorShallow((s) => s.selection.size > 0);
  if (find && designs.length === 0) return null;
  return (
    <Group title="Your designs" extra={<Button small kind="plain" disabled={!chosen} data-tip="Keep what is selected for all of your projects: a title, a logo with its sound, a whole opener" onClick={saveDesign}><BookmarkPlus size={13} />Save selection</Button>}>
      {designs.length === 0 ? <p className="note">Select titles, shapes, clips or sounds and save them here. You then have them in every project.</p> : (
        <div className="cards wide">
          {designs.map((d) => {
            const length = lengthOf(d);
            const use = () => useDesign(d);
            return (
              <SceneCard key={d.id} name={`saved:${d.id}:${[...filesOf(d.project)].every((id) => mediaOf(id)) ? '' : 'waiting'}`} label={d.name} make={designScene(d, length)} at={Math.min(length / 2, 1.8)} seconds={Math.min(length, 5)} onUse={use} menu={() => savedMenu(d, use)}
                onDrag={(e) => dragOut(e, { label: d.name, incoming: () => incomingDesign(d), click: use, onPicture: d.project.clips.length > 0 ? undefined : (x, y) => useDesign(d, { x, y }) })} />
            );
          })}
        </div>
      )}
    </Group>
  );
}

export function LookCard({ saved, now, on }: { saved: Saved; now: string; on: boolean }) {
  const use = () => useLook(saved);
  return (
    <SceneCard name={`look:${saved.id}:${now}`} label={saved.name} on={on} plus={false} at={0.1} make={() => withLook(sceneProject({ clips: [sceneClip('@now')] }), saved, new Set(['s@now']))} onUse={use} menu={() => savedMenu(saved, use)}
      onDrag={(e) => dragOnto(e, { label: saved.name, fits: (x) => ['clips', 'overlays', 'adjustments'].includes(x.list), drop: (x) => useLook(saved, [x]), click: use })} />
  );
}
