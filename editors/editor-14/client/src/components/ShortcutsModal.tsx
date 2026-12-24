import { X } from 'lucide-react';

interface ShortcutsModalProps {
  onClose: () => void;
}

const SHORTCUTS = [
  ['Space', 'Play / Pause'],
  ['S or B', 'Split selected clip or audio at playhead'],
  ['T', 'Add title at playhead'],
  ['Delete / Backspace', 'Delete selected item'],
  ['Cmd/Ctrl + Z', 'Undo'],
  ['Cmd/Ctrl + Shift + Z', 'Redo'],
  [', / .', 'Step backward / forward 1 frame'],
  ['Home / End', 'Jump to start / end'],
  ['Shift + Z', 'Zoom timeline to fit'],
  ['N', 'Toggle magnetic snapping'],
];

export function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs">
      <div className="w-full max-w-sm rounded-xl bg-[#161a22] border border-[#2a303e] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#242a36]">
          <h2 className="text-sm font-semibold text-zinc-100">Keyboard Shortcuts</h2>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-[#242a36] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 space-y-2">
          {SHORTCUTS.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between text-xs py-1">
              <span className="text-zinc-400">{desc}</span>
              <kbd className="px-2 py-0.5 rounded bg-[#0d1016] border border-[#2a3140] text-zinc-200 font-mono text-[11px]">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
