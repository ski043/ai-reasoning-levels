// Taking over the light and the colours of another shot, chosen from small pictures or in the timeline.
import { SwatchBook } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { findItem, itemName } from '../../edit/ops';
import { getMedia, getProject, useEditor } from '../../state/store';
import { Button, Popover, Tile, TileGrid } from '../../ui';
import { isShot, matchShot, otherShots, type Shot } from '../model/shots';
import { useOnlyItem } from '../model/only';
import { tileProject } from '../stills/draw';
import { pictureFor, usePictureId } from '../stills/pictures';
import { Still } from '../stills/Still';
import css from './MatchShot.module.css';

export function MatchShot() {
  const only = useOnlyItem<Shot>(), media = useEditor((s) => s.media), [open, setOpen] = useState(false);
  const some = useEditor((s) => !!only && !!s.project && [...s.project.clips, ...(s.project.overlays ?? [])].some((x) => x.id !== only.id && isShot(x, media)));
  if (!only || !isShot(only.item, media)) return null;
  return (
    <Popover
      title="Match to another shot" heading width={296} align="end" open={open} onOpenChange={setOpen}
      trigger={<Button size="s" icon={SwatchBook} disabled={!some} aria-label="Match to another shot" title={some ? undefined : 'There is no other shot in the video'}>Match to another shot</Button>}
    >
      {(close) => <Shots own={only.item} onPick={(id) => { close(); void matchShot(only.id, id); }} />}
    </Popover>
  );
}

function Shots({ own, onPick }: { own: Shot; onPick(id: string): void }) {
  const p = useEditor((s) => s.project), media = useEditor((s) => s.media), shots = useMemo(() => (p ? otherShots(p, own, media) : []), [p, own, media]);
  useEffect(() => {
    // Before the timeline gets it: there the same press would select the clip and close this panel.
    const press = (e: PointerEvent) => {
      const id = e.button === 0 && e.target instanceof Element && e.target.closest<HTMLElement>('[data-item-id]')?.dataset.itemId, x = id && findItem(getProject()!, id)?.item;
      if (!x || x.id === own.id || !isShot(x as Shot, useEditor.getState().media)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      onPick(x.id);
    };
    window.addEventListener('pointerdown', press, true);
    return () => window.removeEventListener('pointerdown', press, true);
  });
  return (
    <>
      <p className={css.hint}>Sets light and colour so that this shot looks like the one you choose, here or in the timeline.</p>
      <TileGrid label="Shots" minWidth={120}>{shots.map((x) => <ShotTile key={x.id} shot={x} onPick={() => onPick(x.id)} />)}</TileGrid>
    </>
  );
}

function ShotTile({ shot, onPick }: { shot: Shot; onPick(): void }) {
  const project = useEditor((s) => s.project), media = useEditor((s) => s.media[shot.mediaId ?? '']), picture = usePictureId(pictureFor(shot, media, shot.start + (shot.out - shot.in) * 0.3));
  // Only the picture and the colours count, not where the shot lies in the video.
  const scene = useMemo(() => {
    const { color, look, lut, crop } = shot;
    return project && picture ? { frame: 0, project: tileProject(project, { id: 'tile', mediaId: picture, start: 0, in: 0, out: 1, volume: 1, fadeIn: 0, fadeOut: 0, fit: 'cover', color, look, lut, crop }, picture, 1) } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shot, picture, project?.luts]);
  return <Tile isFile={!shot.name} title={itemName(shot, getMedia)} thumb={<Still scene={scene} />} onSelect={onPick} onOpen={onPick} />;
}
