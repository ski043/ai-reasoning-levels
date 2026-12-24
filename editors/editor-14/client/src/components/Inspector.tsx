import { Scissors, Trash2, Type } from 'lucide-react';
import type { AudioItem, ClipItem, MediaItem, Project, TitleItem } from '../../../shared/types.js';
import type { Selection } from './PreviewMonitor.js';

interface InspectorProps {
  project: Project;
  mediaMap: Map<string, MediaItem>;
  selection: Selection;
  onUpdateClip: (id: string, patch: Partial<ClipItem>, recordHistory?: boolean) => void;
  onUpdateAudio: (id: string, patch: Partial<AudioItem>, recordHistory?: boolean) => void;
  onUpdateTitle: (id: string, patch: Partial<TitleItem>, recordHistory?: boolean) => void;
  onUpdateProjectMeta: (patch: Partial<Pick<Project, 'width' | 'height' | 'fps'>>) => void;
  onSplitSelected: () => void;
  onDeleteSelected: () => void;
  onAddTitle: () => void;
}

const COLOR_SWATCHES = ['#ffffff', '#facc15', '#22d3ee', '#f87171', '#4ade80', '#c084fc', '#000000'];

const RESOLUTION_PRESETS = [
  { label: '1080p HD (16:9)', width: 1920, height: 1080 },
  { label: '720p HD (16:9)', width: 1280, height: 720 },
  { label: '4K UHD (16:9)', width: 3840, height: 2160 },
  { label: 'Shorts / Reels (9:16)', width: 1080, height: 1920 },
  { label: 'Square (1:1)', width: 1080, height: 1080 },
];

export function Inspector({
  project,
  mediaMap,
  selection,
  onUpdateClip,
  onUpdateAudio,
  onUpdateTitle,
  onUpdateProjectMeta,
  onSplitSelected,
  onDeleteSelected,
  onAddTitle,
}: InspectorProps) {
  const selectedClip =
    selection?.type === 'clip' ? project.clips.find((c) => c.id === selection.id) : null;
  const selectedAudio =
    selection?.type === 'audio' ? project.audio.find((a) => a.id === selection.id) : null;
  const selectedTitle =
    selection?.type === 'title' ? project.titles.find((t) => t.id === selection.id) : null;

  return (
    <div className="flex flex-col h-full bg-[#12151b] border-l border-[#222731] select-none overflow-y-auto">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#222731]">
        <span className="text-sm font-medium text-zinc-200">
          {selectedClip
            ? 'Clip Inspector'
            : selectedAudio
              ? 'Audio Inspector'
              : selectedTitle
                ? 'Title Inspector'
                : 'Project Settings'}
        </span>
        {(selectedClip || selectedAudio || selectedTitle) && (
          <div className="flex items-center gap-1">
            {(selectedClip || selectedAudio) && (
              <button
                onClick={onSplitSelected}
                title="Split at playhead (S)"
                className="p-1.5 rounded hover:bg-[#222731] text-zinc-400 hover:text-cyan-300 cursor-pointer"
              >
                <Scissors className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={onDeleteSelected}
              title="Delete (Backspace)"
              className="p-1.5 rounded hover:bg-red-950/60 text-zinc-400 hover:text-red-400 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div className="p-3.5 space-y-4 text-xs">
        {selectedClip && (
          <>
            <div>
              <div className="text-zinc-400 mb-1">Source</div>
              <div className="text-zinc-200 font-medium truncate">
                {mediaMap.get(selectedClip.mediaId)?.name || selectedClip.mediaId}
              </div>
              <div className="text-zinc-500 mt-0.5 tabular-nums">
                Duration: {(selectedClip.out - selectedClip.in).toFixed(2)}s · Start: {selectedClip.start.toFixed(2)}s
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#222731]">
              <div className="flex justify-between">
                <span className="text-zinc-400">Volume</span>
                <span className="text-zinc-200 tabular-nums">{Math.round(selectedClip.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selectedClip.volume}
                onChange={(e) => onUpdateClip(selectedClip.id, { volume: Number(e.target.value) }, true)}
                className="w-full"
              />
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#222731]">
              <div className="flex justify-between">
                <span className="text-zinc-400">Fade In</span>
                <span className="text-zinc-200 tabular-nums">{selectedClip.fadeIn.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, (selectedClip.out - selectedClip.in) / 2)}
                step={0.05}
                value={selectedClip.fadeIn}
                onChange={(e) => onUpdateClip(selectedClip.id, { fadeIn: Number(e.target.value) }, true)}
                className="w-full"
              />

              <div className="flex justify-between pt-1">
                <span className="text-zinc-400">Fade Out</span>
                <span className="text-zinc-200 tabular-nums">{selectedClip.fadeOut.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, (selectedClip.out - selectedClip.in) / 2)}
                step={0.05}
                value={selectedClip.fadeOut}
                onChange={(e) => onUpdateClip(selectedClip.id, { fadeOut: Number(e.target.value) }, true)}
                className="w-full"
              />
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#222731]">
              <div className="flex items-center justify-between">
                <span className="text-zinc-300 font-medium">Color</span>
                <button
                  onClick={() =>
                    onUpdateClip(selectedClip.id, { brightness: 0, contrast: 1, saturation: 1 }, true)
                  }
                  className="text-[11px] text-cyan-400 hover:text-cyan-300 cursor-pointer"
                >
                  Reset
                </button>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-400">Brightness</span>
                <span className="text-zinc-200 tabular-nums">{Math.round((selectedClip.brightness ?? 0) * 100)}%</span>
              </div>
              <input
                type="range"
                min={-0.5}
                max={0.5}
                step={0.02}
                value={selectedClip.brightness ?? 0}
                onChange={(e) => onUpdateClip(selectedClip.id, { brightness: Number(e.target.value) }, true)}
                className="w-full"
              />

              <div className="flex justify-between">
                <span className="text-zinc-400">Contrast</span>
                <span className="text-zinc-200 tabular-nums">{Math.round((selectedClip.contrast ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={1.8}
                step={0.02}
                value={selectedClip.contrast ?? 1}
                onChange={(e) => onUpdateClip(selectedClip.id, { contrast: Number(e.target.value) }, true)}
                className="w-full"
              />

              <div className="flex justify-between">
                <span className="text-zinc-400">Saturation</span>
                <span className="text-zinc-200 tabular-nums">{Math.round((selectedClip.saturation ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selectedClip.saturation ?? 1}
                onChange={(e) => onUpdateClip(selectedClip.id, { saturation: Number(e.target.value) }, true)}
                className="w-full"
              />
            </div>
          </>
        )}

        {selectedAudio && (
          <>
            <div>
              <div className="text-zinc-400 mb-1">Audio Source</div>
              <div className="text-zinc-200 font-medium truncate">
                {mediaMap.get(selectedAudio.mediaId)?.name || selectedAudio.mediaId}
              </div>
              <div className="text-zinc-500 mt-0.5 tabular-nums">
                Duration: {(selectedAudio.out - selectedAudio.in).toFixed(2)}s · Start: {selectedAudio.start.toFixed(2)}s
              </div>
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#222731]">
              <div className="flex justify-between">
                <span className="text-zinc-400">Volume</span>
                <span className="text-zinc-200 tabular-nums">{Math.round(selectedAudio.volume * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={selectedAudio.volume}
                onChange={(e) => onUpdateAudio(selectedAudio.id, { volume: Number(e.target.value) }, true)}
                className="w-full"
              />
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#222731]">
              <div className="flex justify-between">
                <span className="text-zinc-400">Fade In</span>
                <span className="text-zinc-200 tabular-nums">{selectedAudio.fadeIn.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, (selectedAudio.out - selectedAudio.in) / 2)}
                step={0.05}
                value={selectedAudio.fadeIn}
                onChange={(e) => onUpdateAudio(selectedAudio.id, { fadeIn: Number(e.target.value) }, true)}
                className="w-full"
              />

              <div className="flex justify-between pt-1">
                <span className="text-zinc-400">Fade Out</span>
                <span className="text-zinc-200 tabular-nums">{selectedAudio.fadeOut.toFixed(2)}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0.1, (selectedAudio.out - selectedAudio.in) / 2)}
                step={0.05}
                value={selectedAudio.fadeOut}
                onChange={(e) => onUpdateAudio(selectedAudio.id, { fadeOut: Number(e.target.value) }, true)}
                className="w-full"
              />
            </div>
          </>
        )}

        {selectedTitle && (
          <>
            <div className="space-y-1.5">
              <label className="text-zinc-400 block">Text</label>
              <textarea
                rows={3}
                value={selectedTitle.text}
                onChange={(e) => onUpdateTitle(selectedTitle.id, { text: e.target.value }, true)}
                onKeyDown={(e) => e.stopPropagation()}
                className="w-full px-2.5 py-2 rounded-md bg-[#0d1016] border border-[#2a303e] text-zinc-100 text-xs focus:outline-none focus:border-cyan-400 resize-none"
              />
            </div>

            <div className="space-y-2.5 pt-2 border-t border-[#222731]">
              <div className="flex justify-between">
                <span className="text-zinc-400">Size</span>
                <span className="text-zinc-200 tabular-nums">{Math.round(selectedTitle.size * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.03}
                max={0.25}
                step={0.005}
                value={selectedTitle.size}
                onChange={(e) => onUpdateTitle(selectedTitle.id, { size: Number(e.target.value) }, true)}
                className="w-full"
              />

              <div className="grid grid-cols-2 gap-2 pt-1">
                <div>
                  <span className="text-zinc-400 block mb-1">X Position</span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.01}
                    value={selectedTitle.x}
                    onChange={(e) => onUpdateTitle(selectedTitle.id, { x: Number(e.target.value) }, true)}
                    className="w-full"
                  />
                </div>
                <div>
                  <span className="text-zinc-400 block mb-1">Y Position</span>
                  <input
                    type="range"
                    min={0.05}
                    max={0.95}
                    step={0.01}
                    value={selectedTitle.y}
                    onChange={(e) => onUpdateTitle(selectedTitle.id, { y: Number(e.target.value) }, true)}
                    className="w-full"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#222731]">
              <span className="text-zinc-400 block">Color</span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {COLOR_SWATCHES.map((c) => (
                  <button
                    key={c}
                    onClick={() => onUpdateTitle(selectedTitle.id, { color: c }, true)}
                    className={`w-5 h-5 rounded-full border cursor-pointer ${
                      selectedTitle.color.toLowerCase() === c ? 'border-cyan-400 scale-110' : 'border-zinc-600'
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
                <input
                  type="color"
                  value={selectedTitle.color}
                  onChange={(e) => onUpdateTitle(selectedTitle.id, { color: e.target.value }, true)}
                  className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#222731]">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">Background Box</span>
                <span className="text-zinc-200 tabular-nums">{Math.round((selectedTitle.bgOpacity ?? 0) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.9}
                step={0.05}
                value={selectedTitle.bgOpacity ?? 0}
                onChange={(e) => onUpdateTitle(selectedTitle.id, { bgOpacity: Number(e.target.value) }, true)}
                className="w-full"
              />
              <label className="flex items-center gap-2 text-zinc-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selectedTitle.shadow !== false}
                  onChange={(e) => onUpdateTitle(selectedTitle.id, { shadow: e.target.checked }, true)}
                />
                Drop shadow
              </label>
            </div>
          </>
        )}

        {!selectedClip && !selectedAudio && !selectedTitle && (
          <div className="space-y-4">
            <button
              onClick={onAddTitle}
              className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-medium transition-colors cursor-pointer"
            >
              <Type className="w-3.5 h-3.5" />
              Add Title at Playhead
            </button>

            <div className="space-y-2 pt-2 border-t border-[#222731]">
              <label className="text-zinc-400 block">Resolution Preset</label>
              <select
                value={`${project.width}x${project.height}`}
                onChange={(e) => {
                  const [w, h] = e.target.value.split('x').map(Number);
                  if (w && h) onUpdateProjectMeta({ width: w, height: h });
                }}
                className="w-full px-2.5 py-1.5 rounded-md bg-[#0d1016] border border-[#2a303e] text-zinc-200 focus:outline-none focus:border-cyan-400"
              >
                {RESOLUTION_PRESETS.map((p) => (
                  <option key={p.label} value={`${p.width}x${p.height}`}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className="text-zinc-400 block">Frame Rate</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[24, 30, 60].map((fps) => (
                  <button
                    key={fps}
                    onClick={() => onUpdateProjectMeta({ fps })}
                    className={`py-1.5 rounded border text-center cursor-pointer ${
                      project.fps === fps
                        ? 'bg-cyan-500/20 border-cyan-500/50 text-cyan-300 font-medium'
                        : 'bg-[#0d1016] border-[#262c38] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {fps} fps
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-2 border-t border-[#222731] text-zinc-500 space-y-1">
              <div>Clips: {project.clips.length}</div>
              <div>Audio tracks: {project.audio.length}</div>
              <div>Titles: {project.titles.length}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
