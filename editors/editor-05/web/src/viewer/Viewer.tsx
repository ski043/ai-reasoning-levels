import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AudioLines, MonitorX, Play } from 'lucide-react';
import { player, sourceProject } from '../engine/index.ts';
import { useStore } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { pickFiles } from '../state/actions.ts';
import { listItems } from '../edit/model.ts';
import { useEditorShallow } from '../state/editor.ts';
import { Cameras } from './Cameras.tsx';
import { Recent } from './Recent.tsx';
import { Button } from '../ui/kit.tsx';
import { Jobs } from './Marking.tsx';
import { Overlay } from './Overlay.tsx';
import { SourceBar } from './SourceBar.tsx';
import { Transport } from './Transport.tsx';

export function Viewer() {
  const s = useEditorShallow((x) => ({ width: x.doc.width, height: x.doc.height, source: (x.source && x.media.get(x.source.id)) || null, zoom: x.viewerZoom, empty: x.doc.clips.length === 0 && x.doc.titles.length === 0 && listItems(x.doc, 'overlays').length === 0 && listItems(x.doc, 'shapes').length === 0 && x.doc.audio.length === 0, media: x.media.size, fresh: !x.doc.id }));
  const problem = useStore(player.state, (x) => x.problem);
  const section = useRef<HTMLElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState({ w: 640, h: 360 });
  const [full, setFull] = useState(false);

  useLayoutEffect(() => {
    slot.current!.prepend(player.canvasSlot);
    const measure = () => setRoom({ w: area.current!.clientWidth, h: area.current!.clientHeight });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(area.current!);
    return () => watch.disconnect();
  }, []);
  const ratio = window.devicePixelRatio || 1;
  const shown = s.source ? sourceProject(s.source) : s;
  const fit = Math.min(room.w / shown.width, room.h / shown.height);
  const k = s.zoom === 'fit' || s.source ? fit : s.zoom / ratio;
  const width = Math.max(16, Math.round(shown.width * k));
  const height = Math.max(16, Math.round(shown.height * k));
  useEffect(() => { player.setView(Math.round(width * ratio), Math.round(height * ratio)); }, [width, height, ratio]);

  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === section.current);
    const toggle = () => {
      if (document.fullscreenElement) void document.exitFullscreen();
      else void section.current!.requestFullscreen?.().catch(() => undefined);
    };
    document.addEventListener('fullscreenchange', change);
    window.addEventListener('kerf:fullscreen', toggle);
    return () => { document.removeEventListener('fullscreenchange', change); window.removeEventListener('kerf:fullscreen', toggle); };
  }, []);

  return (
    <section ref={section} className={cx('viewer', full && 'full')} aria-label="Preview">
      <div ref={area} className={cx('area', s.zoom !== 'fit' && 'scroll')}>
        <div ref={slot} className="stage" style={{ width, height }}>
          {!s.source && <Overlay width={width} height={height} />}
          {s.source?.type === 'audio' && <div className="soundonly"><AudioLines size={40} /></div>}
          {problem && <div className="problem"><MonitorX size={22} /><strong>The preview cannot be shown</strong><span>{problem}</span></div>}
          {s.empty && !problem && !s.source && (
            <div className="blank">
              <span className="spot"><Play size={20} /></span>
              <strong>{s.media ? 'Put something on the timeline' : 'Start with your footage'}</strong>
              <span>{s.media ? 'Drag it from the library, or click the plus on a thumbnail.' : 'Drop files anywhere, or choose them from your computer.'}</span>
              {!s.media && <Button kind="main" onClick={() => void pickFiles()}>Import files</Button>}
              {s.fresh && height > 330 && <Recent count={width > 720 ? 4 : width > 500 ? 3 : 2} />}
            </div>
          )}
        </div>
      </div>
      <Jobs />
      <Cameras />
      {s.source && <SourceBar key={s.source.id} media={s.source} />}
      <Transport fullscreen={() => window.dispatchEvent(new Event('kerf:fullscreen'))} />
    </section>
  );
}
