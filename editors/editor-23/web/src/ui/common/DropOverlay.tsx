// Files dragged anywhere in the window are imported. (Pasted files are handled together with
// the other paste keys in shortcuts.ts: they land on the timeline at the playhead.)
import { Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { filesFromDrop, importFiles } from '../upload.ts';
import { modalOpen } from './Modal.tsx';
import { openTab } from '../uiStore.ts';

const hasFiles = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files');

export function DropOverlay() {
  const [state, setState] = useState<'off' | 'window' | 'timeline'>('off');

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = () => {
      clearTimeout(timer);
      setState('off');
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      const handled = e.defaultPrevented; // the timeline takes files itself
      e.preventDefault();
      if (!handled && e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      setState(handled || (e.target as Element)?.closest?.('.timeline-pane') ? 'timeline' : 'window');
      // dragover repeats while the pointer is inside; silence means it left
      clearTimeout(timer);
      timer = setTimeout(off, 180);
    };
    const drop = (e: DragEvent) => {
      off();
      if (!hasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      if (modalOpen()) return;
      openTab('media');
      void filesFromDrop(e.dataTransfer!).then((files) => importFiles(files));
    };
    addEventListener('dragover', over);
    addEventListener('drop', drop);
    addEventListener('drop', off, true);
    addEventListener('dragend', off, true);
    return () => {
      clearTimeout(timer);
      removeEventListener('dragover', over);
      removeEventListener('drop', drop);
      removeEventListener('drop', off, true);
      removeEventListener('dragend', off, true);
    };
  }, []);

  if (state !== 'window') return null;
  return (
    <div className="drop-overlay" aria-hidden="true">
      <div>
        <Upload size={34} />
        <strong>Drop to import</strong>
        <span>Videos, music, sounds, images and .srt captions</span>
      </div>
    </div>
  );
}
