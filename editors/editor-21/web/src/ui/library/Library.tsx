import { AudioLines, Blend, Captions, Film, Palette, Shapes, Type } from 'lucide-react';
import { type LibraryTab, useEditor } from '../../state/editor.ts';
import { AudioTab } from './AudioTab.tsx';
import { CaptionsTab } from './CaptionsTab.tsx';
import { ElementsTab } from './ElementsTab.tsx';
import { LooksTab } from './LooksTab.tsx';
import { MediaTab } from './MediaTab.tsx';
import { TextTab } from './TextTab.tsx';
import { TransitionsTab } from './TransitionsTab.tsx';

const TABS: { id: LibraryTab; label: string; icon: typeof Film; view: () => React.ReactNode }[] = [
  { id: 'media', label: 'Media', icon: Film, view: MediaTab },
  { id: 'audio', label: 'Audio', icon: AudioLines, view: AudioTab },
  { id: 'text', label: 'Text', icon: Type, view: TextTab },
  { id: 'elements', label: 'Elements', icon: Shapes, view: ElementsTab },
  { id: 'transitions', label: 'Transitions', icon: Blend, view: TransitionsTab },
  { id: 'looks', label: 'Looks', icon: Palette, view: LooksTab },
  { id: 'captions', label: 'Captions', icon: Captions, view: CaptionsTab },
];

export function Library() {
  const tab = useEditor((s) => s.view.tab);
  const View = (TABS.find((t) => t.id === tab) ?? TABS[0]!).view;
  return (
    <aside className="library">
      <nav aria-label="Library">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => useEditor.getState().setView({ tab: t.id })} aria-pressed={tab === t.id}>
            <t.icon size={18} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="library-body">
        <View />
      </div>
    </aside>
  );
}

/** Make a library card draggable onto the timeline. */
export function draggable(type: string, id: string) {
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('application/x-kerf', JSON.stringify({ type, id }));
      e.dataTransfer.effectAllowed = 'copy';
    },
  };
}
