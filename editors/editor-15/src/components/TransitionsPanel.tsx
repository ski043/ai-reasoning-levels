import { Sparkles, X } from 'lucide-react';
import type { Clip, ClipTransition } from '../types';

const TRANSITIONS: Array<{ type: ClipTransition['type']; label: string; description: string }> = [
  { type: 'dissolve', label: 'Cross dissolve', description: 'Smooth opacity blend into the clip' },
  { type: 'fade', label: 'Fade in', description: 'Clean fade entrance' },
  { type: 'slideleft', label: 'Slide from right', description: 'Clip slides smoothly from the right edge' },
  { type: 'slideright', label: 'Slide from left', description: 'Clip slides smoothly from the left edge' },
];

interface TransitionsPanelProps {
  selectedClip: Clip | null;
  onApplyTransition: (transition: ClipTransition | null) => void;
}

export function TransitionsPanel({ selectedClip, onApplyTransition }: TransitionsPanelProps) {
  return (
    <div className="flex flex-col h-full overflow-y-auto p-3 space-y-3">
      <div className="text-xs text-[#9aa3b8]">
        {selectedClip
          ? 'Apply an entrance transition to the selected video clip.'
          : 'Select a video or image clip on the timeline to apply a transition.'}
      </div>

      <div className="space-y-2">
        {TRANSITIONS.map((tr) => {
          const active = selectedClip?.transitionIn?.type === tr.type;
          return (
            <button
              key={tr.type}
              disabled={!selectedClip}
              onClick={() => onApplyTransition({ type: tr.type, duration: selectedClip?.transitionIn?.duration ?? 0.5 })}
              className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                active
                  ? 'bg-blue-500/15 border-blue-500 text-blue-200'
                  : 'bg-[#181b23] hover:bg-[#1f2430] border-[#262b38] text-[#e2e6f0]'
              }`}
            >
              <div className="flex items-center gap-2 font-medium text-xs">
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                <span>{tr.label}</span>
              </div>
              <div className="text-[11px] text-[#7c8498] mt-1">{tr.description}</div>
            </button>
          );
        })}
      </div>

      {selectedClip?.transitionIn && (
        <div className="p-2.5 rounded-lg bg-[#14171f] border border-[#262b38] space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#9aa3b8]">Duration</span>
            <span className="font-mono text-white">{selectedClip.transitionIn.duration.toFixed(2)}s</span>
          </div>
          <input
            type="range"
            min={0.1}
            max={2}
            step={0.05}
            value={selectedClip.transitionIn.duration}
            onChange={(e) =>
              onApplyTransition({
                ...selectedClip.transitionIn!,
                duration: Number.parseFloat(e.target.value),
              })
            }
            className="w-full"
          />
          <button
            onClick={() => onApplyTransition(null)}
            className="w-full py-1.5 rounded bg-[#232734] hover:bg-red-500/20 text-xs text-[#c7cddb] hover:text-red-300 flex items-center justify-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Remove transition
          </button>
        </div>
      )}
    </div>
  );
}
