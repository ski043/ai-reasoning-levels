import { Keyboard, X } from 'lucide-react';
import { useEditorStore } from '../store/editorStore';

const SHORTCUT_GROUPS = [
  {
    title: 'Playback & Navigation',
    items: [
      ['Space / K', 'Play or Pause'],
      ['J / L', 'Shuttle slow / fast forward'],
      ['← / → or , / .', 'Step backward / forward 1 frame'],
      ['Shift + ← / →', 'Jump backward / forward 1 second'],
      ['Home / End', 'Jump to start / end of timeline'],
    ],
  },
  {
    title: 'Timeline Editing',
    items: [
      ['V', 'Select & trim tool'],
      ['B', 'Blade / Razor split tool'],
      ['S or Cmd/Ctrl + B', 'Split clip at playhead'],
      ['Delete / Backspace', 'Delete selected item'],
      ['Shift + Delete', 'Ripple delete main video clip'],
      ['Cmd/Ctrl + D', 'Duplicate selected item'],
      ['N', 'Toggle magnetic snapping'],
      ['M', 'Add marker at playhead'],
    ],
  },
  {
    title: 'History, Zoom & Export',
    items: [
      ['Cmd/Ctrl + Z', 'Undo'],
      ['Cmd/Ctrl + Shift + Z', 'Redo'],
      ['+ / -', 'Zoom timeline in / out'],
      ['Cmd/Ctrl + E', 'Open Export MP4 dialog'],
      ['?', 'Toggle keyboard shortcuts'],
    ],
  },
];

export function ShortcutsModal() {
  const open = useEditorStore((s) => s.shortcutsModalOpen);
  const setOpen = useEditorStore((s) => s.setShortcutsModalOpen);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-xl rounded-xl bg-[#141720] border border-[#282e3e] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#222736] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">Keyboard shortcuts</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <h3 className="text-xs font-semibold text-amber-400">{group.title}</h3>
              <div className="space-y-1.5">
                {group.items.map(([key, desc]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2 text-xs py-1 border-b border-[#1d2230]"
                  >
                    <span className="text-slate-300">{desc}</span>
                    <kbd className="px-1.5 py-0.5 rounded bg-[#0c0e14] border border-[#2a3042] text-[11px] text-slate-200 font-mono-code shrink-0">
                      {key}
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
}
