import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';
import { openInitial, refreshMedia, startSync } from './sync.ts';
import { loadFonts } from './engine/preview.ts';
import { transport } from './engine/transport.ts';
import { playback } from './engine/preview.ts';
import { useStore } from './store.ts';
import { audioEngine } from './engine/audio.ts';
import { buildLayout, PAD, RULER } from './timeline/layout.ts';

startSync();
void refreshMedia().catch(() => {});
void openInitial();
void loadFonts();
// Creating the audio system takes a moment: do it at the first click or key, not at the first Play.
for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => audioEngine.ensureContext(), { once: true, capture: true });

/** Where a timeline item is on screen (the timeline is one canvas). */
function itemRect(id: string): { x: number; y: number; w: number; h: number } | null {
  const { data, pxPerSec } = useStore.getState();
  const el = document.querySelector('[data-testid=timeline-scroll]');
  const box = data ? buildLayout(data).byId.get(id) : null;
  if (!el || !box) return null;
  const rect = el.getBoundingClientRect();
  return {
    x: rect.left + PAD + box.start * pxPerSec - el.scrollLeft,
    y: rect.top + RULER + box.row.y - el.scrollTop,
    w: (box.end - box.start) * pxPerSec,
    h: box.row.h,
  };
}

// For automated tests.
(window as unknown as Record<string, unknown>).cutwright = { store: useStore, transport, playback, audio: audioEngine, itemRect };

createRoot(document.getElementById('root')!).render(<App />);
