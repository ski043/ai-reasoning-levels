import { ArrowLeftRight, Captions, Film, LoaderCircle, Music, Palette, Shapes, Type } from 'lucide-react';
import type { LibraryTab } from '../uiStore.ts';
import { useUi } from '../uiStore.ts';
import { useUploads } from '../upload.ts';
import { AudioTab } from './AudioTab.tsx';
import { Boundary } from './Boundary.tsx';
import { CaptionsTab } from './CaptionsTab.tsx';
import { ElementsTab } from './ElementsTab.tsx';
import { LooksTab } from './LooksTab.tsx';
import { MediaTab } from './MediaTab.tsx';
import { useTakes } from './takes.ts';
import { TitlesTab } from './TitlesTab.tsx';
import { TransitionsTab } from './TransitionsTab.tsx';

const TABS: { id: LibraryTab; label: string; icon: typeof Film; body: () => React.ReactNode }[] = [
  { id: 'media', label: 'Media', icon: Film, body: MediaTab },
  { id: 'titles', label: 'Titles', icon: Type, body: TitlesTab },
  { id: 'elements', label: 'Elements', icon: Shapes, body: ElementsTab },
  { id: 'transitions', label: 'Transitions', icon: ArrowLeftRight, body: TransitionsTab },
  { id: 'looks', label: 'Looks', icon: Palette, body: LooksTab },
  { id: 'audio', label: 'Audio', icon: Music, body: AudioTab },
  { id: 'captions', label: 'Captions', icon: Captions, body: CaptionsTab },
];

/** recordings on their way to the server, said on every tab while the editing goes on */
function SavingTakes() {
  const takes = useTakes((s) => s.takes);
  const uploads = useUploads((s) => s.uploads);
  const saving = takes.filter((t) => t.error === null && !t.elsewhere);
  if (!saving.length) return null;
  let total = 0;
  let sent = 0;
  for (const f of saving.flatMap((t) => t.files)) {
    const going = uploads.find((u) => u.name === f.file.name);
    total += f.file.size;
    sent += going ? going.progress * f.file.size : f.mediaId ? f.file.size : 0;
  }
  const uploading = total > 0 && sent < total;
  return (
    <div className="saving-takes" role="status">
      <span>
        <LoaderCircle size={13} className="spin" /> {uploading ? `Saving your recording… ${Math.floor((sent / total) * 100)}%` : 'Preparing your recording…'}
      </span>
      <progress max={1} value={uploading ? sent / total : undefined} />
    </div>
  );
}

export function Library({ width }: { width: number }) {
  const tab = useUi((s) => s.tab);
  const current = TABS.find((t) => t.id === tab) ?? TABS[0];
  const Body = current.body;
  return (
    <aside className="library panel" style={{ width }} aria-label="Library">
      <nav className="rail" role="tablist" aria-orientation="vertical">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === current.id}
            className={t.id === current.id ? 'on' : ''}
            onClick={() => useUi.getState().set({ tab: t.id })}
          >
            <t.icon size={18} strokeWidth={1.8} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="library-panel" role="tabpanel" aria-label={current.label}>
        <Boundary
          key={current.id}
          fallback={(again, error) => (
            <div className="empty-note center" role="alert">
              <span>This panel ran into a problem.</span>
              <small>{error.message}</small>
              <button className="btn" onClick={again}>
                Try again
              </button>
            </div>
          )}
        >
          <Body />
        </Boundary>
        <SavingTakes />
      </div>
    </aside>
  );
}
