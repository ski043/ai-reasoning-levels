import { Keyboard, X } from 'lucide-react';

const SHORTCUTS = [
  ['Space / K', 'Play or pause preview'],
  ['Left / Right arrow', 'Step 1 frame back / forward'],
  ['Shift + Left / Right', 'Jump 1 second back / forward'],
  ['Home / End', 'Jump to start / end of timeline'],
  ['V', 'Select tool'],
  ['B', 'Blade (split) tool'],
  ['S', 'Split selected clip (or clip at playhead)'],
  ['Delete / Backspace', 'Delete selected item'],
  ['Shift + Backspace', 'Ripple delete selected video clip'],
  ['Cmd/Ctrl + D', 'Duplicate selected item'],
  ['Cmd/Ctrl + Z', 'Undo'],
  ['Cmd/Ctrl + Shift + Z', 'Redo'],
  ['N', 'Toggle magnetic snapping'],
  ['M', 'Add chapter marker at playhead'],
  ['+ / -', 'Zoom timeline in / out'],
  ['Cmd/Ctrl + E', 'Open Export MP4 dialog'],
];

export function ShortcutsModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#151820] border border-[#2a2f3d] rounded-xl shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#232733] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Keyboard shortcuts</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[#232734] text-[#8b93a7] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 max-h-[65vh] overflow-y-auto divide-y divide-[#202430]">
          {SHORTCUTS.map(([keys, desc]) => (
            <div key={keys} className="py-2 flex items-center justify-between text-xs gap-4">
              <span className="text-[#c7cddb]">{desc}</span>
              <kbd className="px-2 py-0.5 rounded bg-[#0e1015] border border-[#2b3140] font-mono text-[11px] text-blue-300 shrink-0">
                {keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
