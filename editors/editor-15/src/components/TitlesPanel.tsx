import { Plus, Type } from 'lucide-react';
import type { TitleItem } from '../types';
import { formatTimecode, TITLE_PRESETS, type TitlePreset } from '../utils/timeline';

interface TitlesPanelProps {
  titles: TitleItem[];
  fps: number;
  selectedTitleId: string | null;
  onAddTitlePreset: (preset: TitlePreset) => void;
  onSelectTitle: (id: string, jumpToStart: boolean) => void;
}

export function TitlesPanel({
  titles,
  fps,
  selectedTitleId,
  onAddTitlePreset,
  onSelectTitle,
}: TitlesPanelProps) {
  return (
    <div className="flex flex-col h-full overflow-y-auto p-3 space-y-4">
      <div>
        <div className="text-xs font-medium text-[#9aa3b8] mb-2">Title presets</div>
        <div className="space-y-2">
          {TITLE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              onClick={() => onAddTitlePreset(preset)}
              className="w-full text-left p-2.5 rounded-lg bg-[#181b23] hover:bg-[#1f2430] border border-[#262b38] hover:border-blue-500/60 transition-colors group cursor-pointer"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-medium text-white">{preset.label}</span>
                <span className="p-1 rounded bg-blue-500/15 text-blue-400 group-hover:bg-blue-500 group-hover:text-white transition-colors">
                  <Plus className="w-3 h-3" />
                </span>
              </div>
              <div className="text-[11px] text-[#7c8498]">{preset.description}</div>
            </button>
          ))}
        </div>
      </div>

      {titles.length > 0 && (
        <div>
          <div className="text-xs font-medium text-[#9aa3b8] mb-2">
            Titles in timeline ({titles.length})
          </div>
          <div className="space-y-1.5">
            {titles.map((t) => (
              <button
                key={t.id}
                onClick={() => onSelectTitle(t.id, true)}
                className={`w-full text-left px-2.5 py-2 rounded-md border text-xs flex items-center gap-2 transition-colors cursor-pointer ${
                  selectedTitleId === t.id
                    ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                    : 'bg-[#181b23] border-[#262b38] hover:border-[#384054] text-[#d5d9e2]'
                }`}
              >
                <Type className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{t.text.replace(/\n/g, ' ')}</div>
                  <div className="text-[10px] text-[#7c8498] font-mono">
                    {formatTimecode(t.start, fps)} – {formatTimecode(t.end, fps)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
