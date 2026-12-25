// The watermark settings of the whole video: which picture, where, how large, how strong.
import { ImagePlus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { api } from '../../api.ts';
import { useEditor } from '../../state/store.ts';
import type { MediaItem } from '../../../../shared/types.ts';
import { endGesture } from '../inspector/common.tsx';
import { removeWatermark, setWatermark } from '../library/mediaActions.ts';
import { addToLibrary } from '../library/projectFiles.ts';
import { importFiles, pickFiles, waitForMedia } from '../upload.ts';
import { Slider, percent } from './Slider.tsx';
import { cornerOf, cornerPosition, shapeOf, WATERMARK_CORNERS } from './watermark.ts';
import type { Watermark, WatermarkCorner } from './watermark.ts';

const thumb = (m: MediaItem) => `${api.mediaUrl(m.id, 'thumbnail')}?v=${m.status}`;

/** a new picture; one that is already there keeps its place, size and strength */
function use(item: MediaItem) {
  const { project, media, apply } = useEditor.getState();
  if (!project) return;
  const mark = project.watermark;
  if (!mark) return setWatermark(item);
  if (mark.mediaId === item.id) return;
  const corner = cornerOf(mark, shapeOf(media[mark.mediaId]), project);
  apply('Change watermark', (d) => {
    d.watermark = { ...d.watermark!, mediaId: item.id, ...(corner ? cornerPosition(corner, mark.scale, shapeOf(item), d) : {}) };
  });
  addToLibrary(project.id, [item.id]);
}

async function importOne() {
  const project = useEditor.getState().project?.id;
  const [file] = await pickFiles('image/*,.heic', false);
  if (!file) return;
  const [item] = await importFiles([file]);
  if (!item) return;
  if (item.type !== 'image') return useEditor.getState().toast('A watermark has to be a picture.', 'error');
  try {
    const ready = item.status === 'processing' ? await waitForMedia(item.id) : item;
    if (useEditor.getState().project?.id === project) use(ready);
  } catch (e) {
    useEditor.getState().toast(e instanceof Error ? e.message : 'The picture could not be used.', 'error');
  }
}

/** pictures to pick from: those of this video first, and among them see-through ones */
function Pictures({ chosen, onPick }: { chosen?: string; onPick(m: MediaItem): void }) {
  const media = useEditor((s) => s.media);
  const mine = useEditor((s) => s.project?.library);
  const rank = (m: MediaItem) => (mine?.includes(m.id) ? 0 : 2) + (m.hasAlpha ? 0 : 1);
  const images = Object.values(media)
    .filter((m) => m.type === 'image' && m.status === 'ready')
    .sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt))
    .slice(0, 11);
  return (
    <div className="mark-grid">
      {images.map((m) => (
        <button key={m.id} type="button" className={`mark-thumb${m.id === chosen ? ' on' : ''}`} aria-label={`Use ${m.name} as the watermark`} aria-pressed={m.id === chosen} data-tip={m.name} onClick={() => onPick(m)}>
          <img src={thumb(m)} alt="" draggable={false} loading="lazy" />
        </button>
      ))}
      <button type="button" className="mark-thumb import" data-tip="Import a picture, for example your logo" aria-label="Import a picture for the watermark" onClick={() => void importOne()}>
        <ImagePlus size={18} />
      </button>
    </div>
  );
}

export function WatermarkPanel() {
  const project = useEditor((s) => s.project)!;
  const mark = project.watermark ?? null;
  const image = useEditor((s) => (mark ? s.media[mark.mediaId] : undefined));
  const [free, setFree] = useState(false);

  if (!mark) {
    return (
      <>
        <p className="hint">Put your logo or channel name over the whole video. Pick a picture:</p>
        <Pictures onPick={use} />
      </>
    );
  }

  const shape = shapeOf(image);
  const corner = free ? null : cornerOf(mark, shape, project);
  const change = (label: string, patch: Partial<Watermark>, merge?: string) =>
    useEditor.getState().apply(label, (d) => {
      if (d.watermark) Object.assign(d.watermark, patch);
    }, merge);
  const place = (to: WatermarkCorner) => {
    setFree(false);
    change('Move watermark', cornerPosition(to, mark.scale, shape, project));
  };
  // in a corner it stays in the corner while it grows
  const resize = (scale: number) =>
    change('Watermark size', { scale, ...(corner ? cornerPosition(corner, scale, shape, project) : {}) }, 'watermark-size');

  return (
    <>
      <Pictures chosen={mark.mediaId} onPick={use} />
      <div className="mark-places" role="radiogroup" aria-label="Watermark position">
        {WATERMARK_CORNERS.map((c) => (
          <button key={c.id} type="button" role="radio" aria-checked={corner === c.id} className={corner === c.id ? 'on' : ''} onClick={() => place(c.id)}>
            {c.label}
          </button>
        ))}
        <button type="button" role="radio" aria-checked={!corner} className={`free${corner ? '' : ' on'}`} onClick={() => setFree(true)}>
          Free position
        </button>
      </div>
      {!corner && (
        <>
          <Slider label="Across" value={mark.x} min={0} max={1} step={0.005} def={0.5} onChange={(x) => change('Move watermark', { x }, 'watermark-x')} onEnd={endGesture} {...percent} />
          <Slider label="Down" value={mark.y} min={0} max={1} step={0.005} def={0.5} onChange={(y) => change('Move watermark', { y }, 'watermark-y')} onEnd={endGesture} {...percent} />
        </>
      )}
      <Slider label="Size" tip="Width as a part of the picture width" value={mark.scale} min={0.03} max={0.6} step={0.005} def={0.12} onChange={resize} onEnd={endGesture} {...percent} />
      <Slider label="Opacity" value={mark.opacity} min={0.1} max={1} step={0.01} def={0.85} onChange={(opacity) => change('Watermark opacity', { opacity }, 'watermark-opacity')} onEnd={endGesture} {...percent} />
      <button type="button" className="btn wide-button" onClick={removeWatermark}>
        <Trash2 size={13} /> Remove watermark
      </button>
    </>
  );
}
