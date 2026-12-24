import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { useEditorStore } from '../store/editorStore.ts';

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: 'Playback & Navigation',
    items: [
      ['Space', 'Play / Pause'],
      ['J / K / L', 'Reverse / Pause / Forward shuttle (2×, 4×)'],
      ['← / →  or  , / .', 'Step backward / forward 1 frame'],
      ['Shift + ← / →', 'Jump backward / forward 1 second'],
      ['Home / End', 'Jump to start / end of timeline'],
    ],
  },
  {
    title: 'Editing & Tools',
    items: [
      ['V', 'Select & Trim tool'],
      ['B', 'Blade / Razor cut tool'],
      ['S  or  ⌘B', 'Split clip at playhead'],
      ['Delete / Backspace', 'Delete selected item'],
      ['Shift + Backspace', 'Ripple delete clip (closes gap)'],
      ['⌘D', 'Duplicate selected item'],
      ['⌘C / ⌘V', 'Copy & Paste at playhead'],
    ],
  },
  {
    title: 'Timeline & Workspace',
    items: [
      ['⌘Z / ⇧⌘Z', 'Undo / Redo'],
      ['N', 'Toggle magnetic snapping'],
      ['T', 'Insert title at playhead'],
      ['M', 'Add chapter marker at playhead'],
      ['+ / -', 'Zoom timeline in / out'],
      ['Shift + Z', 'Fit entire timeline to view'],
      ['?', 'Show / hide this panel'],
    ],
  },
];

export const ShortcutsModal: React.FC = () => {
  const open = useEditorStore((s) => s.shortcutsModalOpen);
  const setOpen = useEditorStore((s) => s.setShortcutsModalOpen);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[#141820] border border-[#2a3242] rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#232936] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Keyboard Shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-[#222836]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-xs font-semibold text-amber-400">{group.title}</h3>
              <div className="space-y-1.5">
                {group.items.map(([keys, desc]) => (
                  <div
                    key={keys}
                    className="flex items-center justify-between gap-3 py-1 border-b border-[#1d222e] last:border-0"
                  >
                    <span className="text-xs text-slate-300">{desc}</span>
                    <kbd className="shrink-0 px-2 py-0.5 rounded bg-[#0c0f14] border border-[#2b3444] text-[11px] font-mono-code text-slate-200">
                      {keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
