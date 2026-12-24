import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Film,
  Layers,
  Music,
  RotateCcw,
  Trash2,
  Type,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioClip, Clip, MediaItem, OverlayClip, Project, Selection, TitleItem } from '../types';
import { COLOR_PRESETS, getAudioDuration, getClipDuration } from '../utils/timeline';

interface InspectorPanelProps {
  project: Project;
  selection: Selection;
  mediaById: Map<string, MediaItem>;
  onUpdateClip: (id: string, patch: Partial<Clip>) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayClip>) => void;
  onUpdateAudio: (id: string, patch: Partial<AudioClip>) => void;
  onUpdateTitle: (id: string, patch: Partial<TitleItem>) => void;
  onDeleteSelected: () => void;
}

export function InspectorPanel({
  project,
  selection,
  mediaById,
  onUpdateClip,
  onUpdateOverlay,
  onUpdateAudio,
  onUpdateTitle,
  onDeleteSelected,
}: InspectorPanelProps) {
  if (!selection) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center px-6 text-[#7c8498]">
        <div className="w-10 h-10 rounded-xl bg-[#181b23] border border-[#262b38] flex items-center justify-center mb-3">
          <Film className="w-5 h-5 text-[#646d82]" />
        </div>
        <div className="text-xs font-medium text-[#b5bdd0]">Inspector</div>
        <p className="text-[11px] mt-1.5 leading-relaxed">
          Select any clip, audio track, overlay, or title on the timeline to adjust volume, fades, speed, color, or typography.
        </p>
      </div>
    );
  }

  if (selection.kind === 'clip') {
    const clip = project.clips.find((c) => c.id === selection.id);
    if (!clip) return null;
    const media = mediaById.get(clip.mediaId);
    const dur = getClipDuration(clip);

    return (
      <div className="h-full overflow-y-auto p-3.5 space-y-4">
        <div className="flex items-center justify-between pb-2.5 border-b border-[#232733]">
          <div className="flex items-center gap-2 min-w-0">
            <Film className="w-4 h-4 text-blue-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">{media?.name ?? 'Video clip'}</span>
          </div>
          <button
            onClick={onDeleteSelected}
            title="Delete clip"
            className="p-1.5 rounded hover:bg-red-500/20 text-[#8b93a7] hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Timing & Speed */}
        <section className="space-y-2.5">
          <div className="text-xs font-medium text-[#9aa3b8]">Timing</div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-[#181b23] border border-[#262b38] rounded-md px-2.5 py-1.5">
              <div className="text-[10px] text-[#7c8498]">Start</div>
              <div className="font-mono text-white">{clip.start.toFixed(2)}s</div>
            </div>
            <div className="bg-[#181b23] border border-[#262b38] rounded-md px-2.5 py-1.5">
              <div className="text-[10px] text-[#7c8498]">Duration</div>
              <div className="font-mono text-white">{dur.toFixed(2)}s</div>
            </div>
          </div>

          {media?.type === 'video' && (
            <SliderRow
              label="Playback speed"
              value={clip.speed ?? 1}
              min={0.25}
              max={4}
              step={0.05}
              display={`${(clip.speed ?? 1).toFixed(2)}×`}
              onChange={(v) => onUpdateClip(clip.id, { speed: v })}
            />
          )}

          {/* Fit mode */}
          <div className="flex items-center justify-between text-xs pt-1">
            <span className="text-[#9aa3b8]">Frame fit</span>
            <div className="flex bg-[#181b23] border border-[#262b38] rounded-md p-0.5">
              {(['contain', 'cover'] as const).map((fit) => (
                <button
                  key={fit}
                  onClick={() => onUpdateClip(clip.id, { fit })}
                  className={`px-2.5 py-1 rounded text-[11px] capitalize cursor-pointer ${
                    (clip.fit ?? 'contain') === fit
                      ? 'bg-blue-600 text-white'
                      : 'text-[#8b93a7] hover:text-white'
                  }`}
                >
                  {fit === 'contain' ? 'Fit (letterbox)' : 'Fill (crop)'}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Fades */}
        <section className="space-y-2.5 pt-2 border-t border-[#232733]">
          <div className="text-xs font-medium text-[#9aa3b8]">Fades (video & audio)</div>
          <SliderRow
            label="Fade in"
            value={clip.fadeIn}
            min={0}
            max={Math.min(5, dur)}
            step={0.05}
            display={`${clip.fadeIn.toFixed(2)}s`}
            onChange={(v) => onUpdateClip(clip.id, { fadeIn: v })}
          />
          <SliderRow
            label="Fade out"
            value={clip.fadeOut}
            min={0}
            max={Math.min(5, dur)}
            step={0.05}
            display={`${clip.fadeOut.toFixed(2)}s`}
            onChange={(v) => onUpdateClip(clip.id, { fadeOut: v })}
          />
        </section>

        {/* Audio */}
        {media?.type === 'video' && media.hasAudio && (
          <section className="space-y-2.5 pt-2 border-t border-[#232733]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#9aa3b8]">Clip audio</span>
              <button
                onClick={() => onUpdateClip(clip.id, { muted: !clip.muted })}
                className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                  clip.muted ? 'bg-red-500/20 text-red-300' : 'bg-[#1e222c] text-[#cbd2e1]'
                }`}
              >
                {clip.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                {clip.muted ? 'Muted' : 'Active'}
              </button>
            </div>
            <SliderRow
              label="Volume"
              value={clip.volume}
              min={0}
              max={2}
              step={0.02}
              display={`${Math.round(clip.volume * 100)}%`}
              onChange={(v) => onUpdateClip(clip.id, { volume: v })}
            />
          </section>
        )}

        {/* Color & Look */}
        <section className="space-y-2.5 pt-2 border-t border-[#232733]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#9aa3b8]">Color & look</span>
            <button
              onClick={() =>
                onUpdateClip(clip.id, { brightness: 0, contrast: 1, saturation: 1, blur: 0 })
              }
              title="Reset color adjustments"
              className="text-[11px] text-[#8b93a7] hover:text-white flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              Reset
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {COLOR_PRESETS.map((p) => (
              <button
                key={p.name}
                onClick={() =>
                  onUpdateClip(clip.id, {
                    brightness: p.brightness,
                    contrast: p.contrast,
                    saturation: p.saturation,
                    blur: p.blur,
                  })
                }
                className="py-1 px-2 rounded bg-[#181b23] hover:bg-[#232836] border border-[#262b38] text-[11px] text-[#d5d9e2] cursor-pointer"
              >
                {p.name}
              </button>
            ))}
          </div>

          <SliderRow
            label="Brightness"
            value={clip.brightness ?? 0}
            min={-0.5}
            max={0.5}
            step={0.02}
            display={`${Math.round((clip.brightness ?? 0) * 100)}%`}
            onChange={(v) => onUpdateClip(clip.id, { brightness: v })}
          />
          <SliderRow
            label="Contrast"
            value={clip.contrast ?? 1}
            min={0.2}
            max={2}
            step={0.02}
            display={`${Math.round((clip.contrast ?? 1) * 100)}%`}
            onChange={(v) => onUpdateClip(clip.id, { contrast: v })}
          />
          <SliderRow
            label="Saturation"
            value={clip.saturation ?? 1}
            min={0}
            max={2.5}
            step={0.05}
            display={`${Math.round((clip.saturation ?? 1) * 100)}%`}
            onChange={(v) => onUpdateClip(clip.id, { saturation: v })}
          />
          <SliderRow
            label="Blur"
            value={clip.blur ?? 0}
            min={0}
            max={15}
            step={0.5}
            display={`${(clip.blur ?? 0).toFixed(1)}px`}
            onChange={(v) => onUpdateClip(clip.id, { blur: v })}
          />
        </section>
      </div>
    );
  }

  if (selection.kind === 'overlay') {
    const ov = (project.overlayClips ?? []).find((o) => o.id === selection.id);
    if (!ov) return null;
    const media = mediaById.get(ov.mediaId);
    const dur = ov.out - ov.in;

    return (
      <div className="h-full overflow-y-auto p-3.5 space-y-4">
        <div className="flex items-center justify-between pb-2.5 border-b border-[#232733]">
          <div className="flex items-center gap-2 min-w-0">
            <Layers className="w-4 h-4 text-purple-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">{media?.name ?? 'Overlay'}</span>
          </div>
          <button
            onClick={onDeleteSelected}
            className="p-1.5 rounded hover:bg-red-500/20 text-[#8b93a7] hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <section className="space-y-2.5">
          <div className="text-xs font-medium text-[#9aa3b8]">Picture-in-Picture</div>
          <SliderRow
            label="Position X"
            value={ov.x}
            min={0}
            max={1}
            step={0.01}
            display={`${Math.round(ov.x * 100)}%`}
            onChange={(v) => onUpdateOverlay(ov.id, { x: v })}
          />
          <SliderRow
            label="Position Y"
            value={ov.y}
            min={0}
            max={1}
            step={0.01}
            display={`${Math.round(ov.y * 100)}%`}
            onChange={(v) => onUpdateOverlay(ov.id, { y: v })}
          />
          <SliderRow
            label="Scale"
            value={ov.scale}
            min={0.1}
            max={1}
            step={0.02}
            display={`${Math.round(ov.scale * 100)}%`}
            onChange={(v) => onUpdateOverlay(ov.id, { scale: v })}
          />
          <SliderRow
            label="Opacity"
            value={ov.opacity}
            min={0.1}
            max={1}
            step={0.02}
            display={`${Math.round(ov.opacity * 100)}%`}
            onChange={(v) => onUpdateOverlay(ov.id, { opacity: v })}
          />
        </section>

        <section className="space-y-2.5 pt-2 border-t border-[#232733]">
          <div className="text-xs font-medium text-[#9aa3b8]">Fades & audio</div>
          <SliderRow
            label="Fade in"
            value={ov.fadeIn}
            min={0}
            max={Math.min(3, dur)}
            step={0.05}
            display={`${ov.fadeIn.toFixed(2)}s`}
            onChange={(v) => onUpdateOverlay(ov.id, { fadeIn: v })}
          />
          <SliderRow
            label="Fade out"
            value={ov.fadeOut}
            min={0}
            max={Math.min(3, dur)}
            step={0.05}
            display={`${ov.fadeOut.toFixed(2)}s`}
            onChange={(v) => onUpdateOverlay(ov.id, { fadeOut: v })}
          />
          {media?.hasAudio && (
            <SliderRow
              label="Volume"
              value={ov.volume}
              min={0}
              max={2}
              step={0.05}
              display={`${Math.round(ov.volume * 100)}%`}
              onChange={(v) => onUpdateOverlay(ov.id, { volume: v, muted: v === 0 })}
            />
          )}
        </section>
      </div>
    );
  }

  if (selection.kind === 'audio') {
    const aud = project.audio.find((a) => a.id === selection.id);
    if (!aud) return null;
    const media = mediaById.get(aud.mediaId);
    const dur = getAudioDuration(aud);

    return (
      <div className="h-full overflow-y-auto p-3.5 space-y-4">
        <div className="flex items-center justify-between pb-2.5 border-b border-[#232733]">
          <div className="flex items-center gap-2 min-w-0">
            <Music className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-semibold text-white truncate">{media?.name ?? 'Audio clip'}</span>
          </div>
          <button
            onClick={onDeleteSelected}
            className="p-1.5 rounded hover:bg-red-500/20 text-[#8b93a7] hover:text-red-400 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[#9aa3b8]">Level</span>
            <button
              onClick={() => onUpdateAudio(aud.id, { muted: !aud.muted })}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                aud.muted ? 'bg-red-500/20 text-red-300' : 'bg-[#1e222c] text-[#cbd2e1]'
              }`}
            >
              {aud.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
              {aud.muted ? 'Muted' : 'Active'}
            </button>
          </div>
          <SliderRow
            label="Volume"
            value={aud.volume}
            min={0}
            max={2}
            step={0.02}
            display={`${Math.round(aud.volume * 100)}%`}
            onChange={(v) => onUpdateAudio(aud.id, { volume: v })}
          />
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { label: 'Music 25%', val: 0.25 },
              { label: 'Normal 100%', val: 1 },
              { label: 'Boost 150%', val: 1.5 },
            ].map((p) => (
              <button
                key={p.label}
                onClick={() => onUpdateAudio(aud.id, { volume: p.val, muted: false })}
                className="py-1 px-1.5 rounded bg-[#181b23] hover:bg-[#232836] border border-[#262b38] text-[11px] text-[#d5d9e2] cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2.5 pt-2 border-t border-[#232733]">
          <div className="text-xs font-medium text-[#9aa3b8]">Audio fades & speed</div>
          <SliderRow
            label="Fade in"
            value={aud.fadeIn}
            min={0}
            max={Math.min(8, dur)}
            step={0.05}
            display={`${aud.fadeIn.toFixed(2)}s`}
            onChange={(v) => onUpdateAudio(aud.id, { fadeIn: v })}
          />
          <SliderRow
            label="Fade out"
            value={aud.fadeOut}
            min={0}
            max={Math.min(8, dur)}
            step={0.05}
            display={`${aud.fadeOut.toFixed(2)}s`}
            onChange={(v) => onUpdateAudio(aud.id, { fadeOut: v })}
          />
          <SliderRow
            label="Speed"
            value={aud.speed ?? 1}
            min={0.5}
            max={2}
            step={0.05}
            display={`${(aud.speed ?? 1).toFixed(2)}×`}
            onChange={(v) => onUpdateAudio(aud.id, { speed: v })}
          />
        </section>
      </div>
    );
  }

  // Title inspector
  const title = project.titles.find((t) => t.id === selection.id);
  if (!title) return null;
  const dur = title.end - title.start;

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-4">
      <div className="flex items-center justify-between pb-2.5 border-b border-[#232733]">
        <div className="flex items-center gap-2">
          <Type className="w-4 h-4 text-amber-400" />
          <span className="text-xs font-semibold text-white">Title</span>
        </div>
        <button
          onClick={onDeleteSelected}
          className="p-1.5 rounded hover:bg-red-500/20 text-[#8b93a7] hover:text-red-400 cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <section className="space-y-2">
        <label className="text-xs font-medium text-[#9aa3b8] block">Text</label>
        <textarea
          rows={3}
          value={title.text}
          onChange={(e) => onUpdateTitle(title.id, { text: e.target.value })}
          className="w-full bg-[#181b23] border border-[#2b3140] focus:border-blue-500 rounded-md px-2.5 py-2 text-xs text-white outline-none resize-y"
          placeholder="Enter title text..."
        />
      </section>

      <section className="space-y-2.5 pt-2 border-t border-[#232733]">
        <div className="text-xs font-medium text-[#9aa3b8]">Typography</div>
        <div className="grid grid-cols-2 gap-2">
          <select
            value={title.fontFamily ?? 'sans-serif'}
            onChange={(e) => onUpdateTitle(title.id, { fontFamily: e.target.value })}
            className="bg-[#181b23] border border-[#2b3140] rounded-md px-2 py-1.5 text-xs text-white outline-none"
          >
            <option value="sans-serif">Sans Serif</option>
            <option value="Georgia, serif">Serif</option>
            <option value="Menlo, monospace">Monospace</option>
            <option value="Impact, sans-serif">Impact</option>
          </select>

          <select
            value={title.fontWeight ?? 'bold'}
            onChange={(e) =>
              onUpdateTitle(title.id, { fontWeight: e.target.value as 'normal' | 'bold' | '900' })
            }
            className="bg-[#181b23] border border-[#2b3140] rounded-md px-2 py-1.5 text-xs text-white outline-none"
          >
            <option value="normal">Regular</option>
            <option value="bold">Bold</option>
            <option value="900">Black</option>
          </select>
        </div>

        <SliderRow
          label="Size"
          value={title.size}
          min={0.025}
          max={0.28}
          step={0.005}
          display={`${Math.round(title.size * 100)}%`}
          onChange={(v) => onUpdateTitle(title.id, { size: v })}
        />

        <div className="flex items-center justify-between text-xs">
          <span className="text-[#9aa3b8]">Alignment</span>
          <div className="flex bg-[#181b23] border border-[#262b38] rounded-md p-0.5">
            {(
              [
                { v: 'left', icon: AlignLeft },
                { v: 'center', icon: AlignCenter },
                { v: 'right', icon: AlignRight },
              ] as const
            ).map(({ v, icon: Icon }) => (
              <button
                key={v}
                onClick={() => onUpdateTitle(title.id, { align: v })}
                className={`p-1.5 rounded cursor-pointer ${
                  (title.align ?? 'center') === v
                    ? 'bg-blue-600 text-white'
                    : 'text-[#8b93a7] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="space-y-2.5 pt-2 border-t border-[#232733]">
        <div className="text-xs font-medium text-[#9aa3b8]">Style & colors</div>
        <div className="flex items-center justify-between text-xs">
          <span className="text-[#9aa3b8]">Text color</span>
          <input
            type="color"
            value={title.color.startsWith('#') ? title.color : '#ffffff'}
            onChange={(e) => onUpdateTitle(title.id, { color: e.target.value })}
            className="w-8 h-6 rounded bg-transparent border border-[#2b3140] cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between text-xs">
          <label className="flex items-center gap-2 text-[#9aa3b8] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(title.bgColor)}
              onChange={(e) =>
                onUpdateTitle(title.id, {
                  bgColor: e.target.checked ? 'rgba(10, 12, 16, 0.78)' : null,
                })
              }
            />
            Background pill
          </label>
          {title.bgColor && (
            <input
              type="color"
              value={title.bgColor.startsWith('#') ? title.bgColor : '#0a0c10'}
              onChange={(e) => onUpdateTitle(title.id, { bgColor: e.target.value })}
              className="w-8 h-6 rounded bg-transparent border border-[#2b3140] cursor-pointer"
            />
          )}
        </div>

        <div className="flex items-center justify-between text-xs">
          <label className="flex items-center gap-2 text-[#9aa3b8] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(title.strokeColor && (title.strokeWidth ?? 0) > 0)}
              onChange={(e) =>
                onUpdateTitle(title.id, {
                  strokeColor: e.target.checked ? '#000000' : null,
                  strokeWidth: e.target.checked ? 4 : 0,
                })
              }
            />
            Outline stroke
          </label>
          {title.strokeColor && (title.strokeWidth ?? 0) > 0 && (
            <input
              type="color"
              value={title.strokeColor.startsWith('#') ? title.strokeColor : '#000000'}
              onChange={(e) => onUpdateTitle(title.id, { strokeColor: e.target.value })}
              className="w-8 h-6 rounded bg-transparent border border-[#2b3140] cursor-pointer"
            />
          )}
        </div>

        <label className="flex items-center gap-2 text-xs text-[#9aa3b8] cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(title.shadow)}
            onChange={(e) => onUpdateTitle(title.id, { shadow: e.target.checked })}
          />
          Drop shadow
        </label>
      </section>

      <section className="space-y-2.5 pt-2 border-t border-[#232733]">
        <div className="text-xs font-medium text-[#9aa3b8]">Position & fades</div>
        <div className="grid grid-cols-3 gap-1.5">
          {[
            { label: 'Top', x: 0.5, y: 0.16 },
            { label: 'Center', x: 0.5, y: 0.5 },
            { label: 'Lower', x: 0.5, y: 0.84 },
          ].map((pos) => (
            <button
              key={pos.label}
              onClick={() => onUpdateTitle(title.id, { x: pos.x, y: pos.y })}
              className="py-1 rounded bg-[#181b23] hover:bg-[#232836] border border-[#262b38] text-[11px] text-[#d5d9e2] cursor-pointer"
            >
              {pos.label}
            </button>
          ))}
        </div>

        <SliderRow
          label="Fade in"
          value={title.fadeIn ?? 0}
          min={0}
          max={Math.min(2, dur)}
          step={0.05}
          display={`${(title.fadeIn ?? 0).toFixed(2)}s`}
          onChange={(v) => onUpdateTitle(title.id, { fadeIn: v })}
        />
        <SliderRow
          label="Fade out"
          value={title.fadeOut ?? 0}
          min={0}
          max={Math.min(2, dur)}
          step={0.05}
          display={`${(title.fadeOut ?? 0).toFixed(2)}s`}
          onChange={(v) => onUpdateTitle(title.id, { fadeOut: v })}
        />
      </section>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#9aa3b8]">{label}</span>
        <span className="font-mono text-[#e2e6f0]">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        className="w-full h-1.5"
      />
    </div>
  );
}
