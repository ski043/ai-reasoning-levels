// The timeline: toolbar, track headers and the canvas the clips live on.
import { useEffect, useRef } from 'react';
import { ContextMenu } from './ContextMenu.tsx';
import { TimelineController } from './controller.ts';
import { Headers } from './Headers.tsx';
import { InlineText } from './InlineText.tsx';
import { Notices } from './Notices.tsx';
import { TidyDialog } from '../ui/dialogs/TidyDialog.tsx';
import { PasteSettings } from '../ui/inspector/PasteSettings.tsx';
import { Toolbar } from './Toolbar.tsx';
import './timeline.css';

export function Timeline() {
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const top = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const controller = new TimelineController({
      scroller: scroller.current!, content: content.current!, sticky: sticky.current!, base: base.current!, top: top.current!,
    });
    return () => controller.dispose();
  }, []);

  return (
    <div className="tl-root">
      <Toolbar />
      <div className="tl-body">
        <Headers scroller={scroller} />
        <div className="tl-stage">
          <div className="tl-scroller" ref={scroller} tabIndex={-1} aria-label="Timeline">
            <div className="tl-content" ref={content}>
              <div className="tl-sticky" ref={sticky}>
                <canvas ref={base} />
                <canvas ref={top} />
              </div>
            </div>
          </div>
          <InlineText />
        </div>
      </div>
      <ContextMenu />
      <Notices />
      <TidyDialog />
      <PasteSettings />
    </div>
  );
}
