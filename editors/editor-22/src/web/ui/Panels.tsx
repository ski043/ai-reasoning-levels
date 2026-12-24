import { Blend, Captions, FileText, Film, Music, Palette, Shapes, Type, type LucideIcon } from 'lucide-react';
import { setPrefs, useStore, type LeftTab } from '../store.ts';
import { MediaPanel } from './panels/MediaPanel.tsx';
import { ElementsPanel, LooksPanel, TextPanel, TransitionsPanel } from './panels/StylePanels.tsx';
import { AudioPanel } from './panels/AudioPanel.tsx';
import { CaptionsPanel, TranscriptPanel } from './panels/SpeechPanels.tsx';

const TABS: { id: LeftTab; label: string; icon: LucideIcon }[] = [
  { id: 'media', label: 'Media', icon: Film },
  { id: 'audio', label: 'Audio', icon: Music },
  { id: 'text', label: 'Titles', icon: Type },
  { id: 'captions', label: 'Captions', icon: Captions },
  { id: 'transcript', label: 'Transcript', icon: FileText },
  { id: 'elements', label: 'Elements', icon: Shapes },
  { id: 'transitions', label: 'Transitions', icon: Blend },
  { id: 'looks', label: 'Looks', icon: Palette },
];

export function Rail() {
  const tab = useStore((s) => s.prefs.leftTab);
  return (
    <nav className="rail" role="tablist" aria-label="Library">
      {TABS.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} data-testid={`tab-${t.id}`} onClick={() => setPrefs({ leftTab: t.id })}>
          <t.icon size={19} />
          {t.label}
        </button>
      ))}
    </nav>
  );
}

const PANELS: Record<LeftTab, () => React.ReactNode> = {
  media: MediaPanel,
  audio: AudioPanel,
  text: TextPanel,
  captions: CaptionsPanel,
  transcript: TranscriptPanel,
  elements: ElementsPanel,
  transitions: TransitionsPanel,
  looks: LooksPanel,
};

export function Panel() {
  const tab = useStore((s) => s.prefs.leftTab);
  const Body = PANELS[tab] ?? MediaPanel;
  return (
    <aside className="panel" data-testid="panel">
      <Body />
    </aside>
  );
}
