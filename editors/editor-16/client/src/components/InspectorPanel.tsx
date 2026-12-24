import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FlipHorizontal,
  FlipVertical,
  Music,
  RotateCcw,
  Scissors,
  Sliders,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  COLOR_PRESETS,
  formatShortDuration,
  getClipDuration,
  getClipSpeed,
  getProjectDuration,
  TRANSITION_OPTIONS,
} from '@shared/timelineMath';
import {
  AVAILABLE_FONTS,
  type AudioClip,
  type Clip,
  type FitMode,
  type OverlayClip,
  type TitleAnimation,
  type TitleItem,
  type TransitionType,
} from '@shared/types';
import { useEditorStore } from '../store/editorStore';

const COLOR_SWATCHES = [
  '#ffffff',
  '#fde047',
  '#f59e0b',
  '#38bdf8',
  '#34d399',
  '#f43f5e',
  '#a78bfa',
  '#0b0d11',
];

function SliderField({
  label,
  value,
  min,
  max,
  step = 0.01,
  display,
  onChange,
  onStart,
  onEnd,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  onChange: (val: number) => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-400">{label}</span>
        <span className="text-slate-200 tabular-nums font-mono-code">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onMouseDown={onStart}
        onMouseUp={onEnd}
        onTouchStart={onStart}
        onTouchEnd={onEnd}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        className="nle-slider w-full"
      />
    </div>
  );
}

export function InspectorPanel() {
  const project = useEditorStore((s) => s.project);
  const media = useEditorStore((s) => s.media);
  const selection = useEditorStore((s) => s.selection);
  const beginTransaction = useEditorStore((s) => s.beginTransaction);
  const endTransaction = useEditorStore((s) => s.endTransaction);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateAudioClip = useEditorStore((s) => s.updateAudioClip);
  const updateTitle = useEditorStore((s) => s.updateTitle);
  const updateOverlay = useEditorStore((s) => s.updateOverlay);
  const updateProjectSettings = useEditorStore((s) => s.updateProjectSettings);
  const deleteSelected = useEditorStore((s) => s.deleteSelected);
  const detachAudioFromClip = useEditorStore((s) => s.detachAudioFromClip);

  if (!project) return null;

  const selectedClip: Clip | null =
    selection?.kind === 'clip' ? project.clips.find((c) => c.id === selection.id) ?? null : null;
  const selectedAudio: AudioClip | null =
    selection?.kind === 'audio' ? project.audio.find((a) => a.id === selection.id) ?? null : null;
  const selectedTitle: TitleItem | null =
    selection?.kind === 'title' ? project.titles.find((t) => t.id === selection.id) ?? null : null;
  const selectedOverlay: OverlayClip | null =
    selection?.kind === 'overlay'
      ? (project.overlays ?? []).find((o) => o.id === selection.id) ?? null
      : null;

  return (
    <aside className="w-[300px] shrink-0 bg-[#12151c] border-l border-[#222633] flex flex-col overflow-hidden">
      <div className="h-9 px-3 border-b border-[#222633] bg-[#0f1218] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
          <Sliders className="w-3.5 h-3.5 text-amber-400" />
          <span>
            {selectedClip
              ? 'Video clip inspector'
              : selectedAudio
                ? 'Audio clip inspector'
                : selectedTitle
                  ? 'Title inspector'
                  : selectedOverlay
                    ? 'Overlay inspector'
                    : 'Project settings'}
          </span>
        </div>
        {selection && (
          <button
            type="button"
            onClick={() => deleteSelected(false)}
            className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
            title="Delete selected item (Del)"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* VIDEO / IMAGE CLIP INSPECTOR */}
        {selectedClip && (
          <ClipInspector
            clip={selectedClip}
            mediaName={media.find((m) => m.id === selectedClip.mediaId)?.name ?? 'Clip'}
            hasAudio={media.find((m) => m.id === selectedClip.mediaId)?.hasAudio ?? false}
            isImage={media.find((m) => m.id === selectedClip.mediaId)?.type === 'image'}
            onPatch={(patch, rec) => updateClip(selectedClip.id, patch, rec)}
            onDetachAudio={() => detachAudioFromClip(selectedClip.id)}
            onStart={beginTransaction}
            onEnd={endTransaction}
          />
        )}

        {/* AUDIO CLIP INSPECTOR */}
        {selectedAudio && (
          <AudioInspector
            audio={selectedAudio}
            mediaName={media.find((m) => m.id === selectedAudio.mediaId)?.name ?? 'Audio'}
            onPatch={(patch, rec) => updateAudioClip(selectedAudio.id, patch, rec)}
            onStart={beginTransaction}
            onEnd={endTransaction}
          />
        )}

        {/* TITLE INSPECTOR */}
        {selectedTitle && (
          <TitleInspector
            title={selectedTitle}
            onPatch={(patch, rec) => updateTitle(selectedTitle.id, patch, rec)}
            onStart={beginTransaction}
            onEnd={endTransaction}
          />
        )}

        {/* OVERLAY INSPECTOR */}
        {selectedOverlay && (
          <OverlayInspector
            overlay={selectedOverlay}
            mediaName={media.find((m) => m.id === selectedOverlay.mediaId)?.name ?? 'Overlay'}
            hasAudio={media.find((m) => m.id === selectedOverlay.mediaId)?.hasAudio ?? false}
            onPatch={(patch, rec) => updateOverlay(selectedOverlay.id, patch, rec)}
            onStart={beginTransaction}
            onEnd={endTransaction}
          />
        )}

        {/* PROJECT SETTINGS (nothing selected) */}
        {!selectedClip && !selectedAudio && !selectedTitle && !selectedOverlay && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs text-slate-400 block">Project name</label>
              <input
                type="text"
                value={project.name}
                onChange={(e) => updateProjectSettings({ name: e.target.value })}
                className="w-full h-8 px-2.5 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-slate-100 outline-none focus:border-amber-500/60"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-xs text-slate-400 block">Width (px)</label>
                <input
                  type="number"
                  min={16}
                  max={7680}
                  step={2}
                  value={project.width}
                  onChange={(e) => {
                    const v = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(v) && v >= 16 && v <= 7680) {
                      updateProjectSettings({ width: v });
                    }
                  }}
                  className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-slate-100 tabular-nums outline-none focus:border-amber-500/60"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-slate-400 block">Height (px)</label>
                <input
                  type="number"
                  min={16}
                  max={7680}
                  step={2}
                  value={project.height}
                  onChange={(e) => {
                    const v = Number.parseInt(e.target.value, 10);
                    if (Number.isFinite(v) && v >= 16 && v <= 7680) {
                      updateProjectSettings({ height: v });
                    }
                  }}
                  className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-slate-100 tabular-nums outline-none focus:border-amber-500/60"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-400 block">Frame rate (fps)</label>
              <div className="grid grid-cols-4 gap-1">
                {[24, 25, 30, 60].map((fps) => (
                  <button
                    key={fps}
                    type="button"
                    onClick={() => updateProjectSettings({ fps })}
                    className={`h-7 rounded text-xs tabular-nums cursor-pointer ${
                      project.fps === fps
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'bg-[#181c26] text-slate-300 hover:bg-[#232836]'
                    }`}
                  >
                    {fps}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-slate-400 block">Canvas background</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={project.backgroundColor || '#000000'}
                  onChange={(e) => updateProjectSettings({ backgroundColor: e.target.value })}
                  className="w-8 h-8 rounded bg-transparent border border-[#2a3040] cursor-pointer"
                />
                <span className="text-xs font-mono-code text-slate-300">
                  {project.backgroundColor || '#000000'}
                </span>
              </div>
            </div>

            <div className="border-t border-[#202534] pt-3 space-y-1.5 text-xs text-slate-400">
              <div className="flex justify-between">
                <span>Timeline duration</span>
                <span className="text-slate-200 tabular-nums font-mono-code">
                  {formatShortDuration(getProjectDuration(project))}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Video clips</span>
                <span className="text-slate-200 tabular-nums">{project.clips.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Audio clips</span>
                <span className="text-slate-200 tabular-nums">{project.audio.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Titles</span>
                <span className="text-slate-200 tabular-nums">{project.titles.length}</span>
              </div>
              <div className="flex justify-between">
                <span>Saved revision</span>
                <span className="text-slate-200 tabular-nums">v{project.version}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

function ClipInspector({
  clip,
  mediaName,
  hasAudio,
  isImage,
  onPatch,
  onDetachAudio,
  onStart,
  onEnd,
}: {
  clip: Clip;
  mediaName: string;
  hasAudio: boolean;
  isImage: boolean;
  onPatch: (patch: Partial<Clip>, recordHistory?: boolean) => void;
  onDetachAudio: () => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  const dur = getClipDuration(clip);
  const filters = clip.filters ?? {};
  const fit: FitMode = clip.fit ?? 'contain';

  return (
    <div className="space-y-4">
      <div className="p-2.5 rounded-md bg-[#171b24] border border-[#242a38]">
        <div className="text-xs font-medium text-slate-100 truncate">{mediaName}</div>
        <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
          Start {clip.start.toFixed(2)}s · Length {dur.toFixed(2)}s
        </div>
      </div>

      {/* Audio & Fades */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-200">Audio & fades</span>
          {hasAudio && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => onPatch({ muted: !clip.muted })}
                className={`p-1 rounded cursor-pointer ${
                  clip.muted ? 'text-rose-400 bg-rose-500/15' : 'text-slate-400 hover:text-white'
                }`}
                title={clip.muted ? 'Unmute clip' : 'Mute clip'}
              >
                {clip.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
              <button
                type="button"
                onClick={onDetachAudio}
                className="px-1.5 py-0.5 rounded bg-[#1d2230] hover:bg-[#272e40] text-[10px] text-emerald-300 flex items-center gap-1 cursor-pointer"
                title="Extract audio to separate audio track"
              >
                <Music className="w-3 h-3" />
                Detach
              </button>
            </div>
          )}
        </div>

        {hasAudio && (
          <SliderField
            label="Volume"
            value={clip.volume}
            min={0}
            max={2}
            step={0.02}
            display={`${Math.round(clip.volume * 100)}%`}
            onStart={onStart}
            onEnd={onEnd}
            onChange={(v) => onPatch({ volume: v, muted: v === 0 ? true : false }, false)}
          />
        )}

        <SliderField
          label="Fade in (picture & sound)"
          value={clip.fadeIn}
          min={0}
          max={Math.min(5, dur)}
          step={0.05}
          display={`${clip.fadeIn.toFixed(2)}s`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ fadeIn: Math.round(v * 100) / 100 }, false)}
        />

        <SliderField
          label="Fade out (picture & sound)"
          value={clip.fadeOut}
          min={0}
          max={Math.min(5, dur)}
          step={0.05}
          display={`${clip.fadeOut.toFixed(2)}s`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ fadeOut: Math.round(v * 100) / 100 }, false)}
        />
      </div>

      {/* Speed */}
      {!isImage && (
        <div className="border-t border-[#202534] pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200">Playback speed</span>
            <span className="text-[11px] text-amber-400 tabular-nums font-mono-code">
              {getClipSpeed(clip).toFixed(2)}x
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {[0.5, 0.75, 1, 1.5, 2].map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => onPatch({ speed: sp })}
                className={`py-1 rounded text-[11px] tabular-nums cursor-pointer ${
                  Math.abs(getClipSpeed(clip) - sp) < 0.01
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-[#181c26] text-slate-300 hover:bg-[#232938]'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Transform & Fit */}
      <div className="border-t border-[#202534] pt-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-200">Transform & framing</span>
          <button
            type="button"
            onClick={() =>
              onPatch({
                fit: 'contain',
                scale: 1,
                offsetX: 0,
                offsetY: 0,
                rotation: 0,
                flipH: false,
                flipV: false,
                opacity: 1,
              })
            }
            className="text-[11px] text-slate-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1">
          {(['contain', 'cover', 'fill'] as FitMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onPatch({ fit: m })}
              className={`py-1 rounded text-[11px] capitalize cursor-pointer ${
                fit === m
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-[#181c26] text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <SliderField
          label="Scale"
          value={clip.scale ?? 1}
          min={0.25}
          max={3}
          step={0.02}
          display={`${Math.round((clip.scale ?? 1) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ scale: v }, false)}
        />
        <SliderField
          label="Position X"
          value={clip.offsetX ?? 0}
          min={-0.6}
          max={0.6}
          step={0.01}
          display={`${Math.round((clip.offsetX ?? 0) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ offsetX: v }, false)}
        />
        <SliderField
          label="Position Y"
          value={clip.offsetY ?? 0}
          min={-0.6}
          max={0.6}
          step={0.01}
          display={`${Math.round((clip.offsetY ?? 0) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ offsetY: v }, false)}
        />
        <SliderField
          label="Rotation"
          value={clip.rotation ?? 0}
          min={-180}
          max={180}
          step={1}
          display={`${Math.round(clip.rotation ?? 0)}°`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ rotation: v }, false)}
        />
        <SliderField
          label="Opacity"
          value={clip.opacity ?? 1}
          min={0}
          max={1}
          step={0.02}
          display={`${Math.round((clip.opacity ?? 1) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ opacity: v }, false)}
        />

        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => onPatch({ flipH: !clip.flipH })}
            className={`flex-1 py-1.5 rounded text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
              clip.flipH
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-[#181c26] text-slate-300 hover:bg-[#232938]'
            }`}
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
            Flip H
          </button>
          <button
            type="button"
            onClick={() => onPatch({ flipV: !clip.flipV })}
            className={`flex-1 py-1.5 rounded text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
              clip.flipV
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-[#181c26] text-slate-300 hover:bg-[#232938]'
            }`}
          >
            <FlipVertical className="w-3.5 h-3.5" />
            Flip V
          </button>
        </div>
      </div>

      {/* Incoming Transition */}
      <div className="border-t border-[#202534] pt-3 space-y-2">
        <span className="text-xs font-medium text-slate-200 block">Incoming transition</span>
        <select
          value={clip.transitionIn?.type ?? 'none'}
          onChange={(e) => {
            const type = e.target.value as TransitionType;
            onPatch({
              transitionIn:
                type === 'none'
                  ? undefined
                  : { type, duration: clip.transitionIn?.duration ?? 0.5 },
            });
          }}
          className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-slate-200 outline-none focus:border-amber-500/60"
        >
          {TRANSITION_OPTIONS.map((tr) => (
            <option key={tr.type} value={tr.type}>
              {tr.label}
            </option>
          ))}
        </select>
        {clip.transitionIn && clip.transitionIn.type !== 'none' && (
          <SliderField
            label="Transition duration"
            value={clip.transitionIn.duration}
            min={0.1}
            max={Math.min(2, dur * 0.7)}
            step={0.05}
            display={`${clip.transitionIn.duration.toFixed(2)}s`}
            onStart={onStart}
            onEnd={onEnd}
            onChange={(v) =>
              onPatch(
                { transitionIn: { type: clip.transitionIn!.type, duration: Math.round(v * 100) / 100 } },
                false
              )
            }
          />
        )}
      </div>

      {/* Color & Filters */}
      <div className="border-t border-[#202534] pt-3 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-200">Color & look</span>
          <button
            type="button"
            onClick={() => onPatch({ filters: { ...COLOR_PRESETS[0].filters } })}
            className="text-[11px] text-slate-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        <SliderField
          label="Brightness"
          value={filters.brightness ?? 0}
          min={-0.6}
          max={0.6}
          step={0.02}
          display={`${Math.round((filters.brightness ?? 0) * 100)}`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ filters: { ...filters, brightness: v, preset: undefined } }, false)}
        />
        <SliderField
          label="Contrast"
          value={filters.contrast ?? 0}
          min={-0.6}
          max={0.8}
          step={0.02}
          display={`${Math.round((filters.contrast ?? 0) * 100)}`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ filters: { ...filters, contrast: v, preset: undefined } }, false)}
        />
        <SliderField
          label="Saturation"
          value={filters.saturation ?? 0}
          min={-1}
          max={1}
          step={0.02}
          display={`${Math.round((filters.saturation ?? 0) * 100)}`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ filters: { ...filters, saturation: v, preset: undefined } }, false)}
        />
        <SliderField
          label="Temperature"
          value={filters.temperature ?? 0}
          min={-0.8}
          max={0.8}
          step={0.02}
          display={`${Math.round((filters.temperature ?? 0) * 100)}`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ filters: { ...filters, temperature: v, preset: undefined } }, false)}
        />
        <SliderField
          label="Blur"
          value={filters.blur ?? 0}
          min={0}
          max={15}
          step={0.2}
          display={`${(filters.blur ?? 0).toFixed(1)}px`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ filters: { ...filters, blur: v, preset: undefined } }, false)}
        />
        <SliderField
          label="Vignette"
          value={filters.vignette ?? 0}
          min={0}
          max={1}
          step={0.02}
          display={`${Math.round((filters.vignette ?? 0) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ filters: { ...filters, vignette: v, preset: undefined } }, false)}
        />
      </div>
    </div>
  );
}

function AudioInspector({
  audio,
  mediaName,
  onPatch,
  onStart,
  onEnd,
}: {
  audio: AudioClip;
  mediaName: string;
  onPatch: (patch: Partial<AudioClip>, recordHistory?: boolean) => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  const dur = getClipDuration(audio);
  return (
    <div className="space-y-4">
      <div className="p-2.5 rounded-md bg-[#171b24] border border-[#242a38]">
        <div className="text-xs font-medium text-emerald-300 truncate">{mediaName}</div>
        <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
          Start {audio.start.toFixed(2)}s · Length {dur.toFixed(2)}s
        </div>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-slate-200">Level & mixing</span>
          <button
            type="button"
            onClick={() => onPatch({ muted: !audio.muted })}
            className={`px-2 py-0.5 rounded text-xs flex items-center gap-1 cursor-pointer ${
              audio.muted ? 'bg-rose-500/20 text-rose-300' : 'bg-[#1c212e] text-slate-300'
            }`}
          >
            {audio.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
            {audio.muted ? 'Muted' : 'Active'}
          </button>
        </div>

        <SliderField
          label="Volume"
          value={audio.volume}
          min={0}
          max={2}
          step={0.02}
          display={`${Math.round(audio.volume * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ volume: v, muted: v === 0 ? true : false }, false)}
        />
        <SliderField
          label="Fade in"
          value={audio.fadeIn}
          min={0}
          max={Math.min(8, dur)}
          step={0.05}
          display={`${audio.fadeIn.toFixed(2)}s`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ fadeIn: Math.round(v * 100) / 100 }, false)}
        />
        <SliderField
          label="Fade out"
          value={audio.fadeOut}
          min={0}
          max={Math.min(8, dur)}
          step={0.05}
          display={`${audio.fadeOut.toFixed(2)}s`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ fadeOut: Math.round(v * 100) / 100 }, false)}
        />
        <SliderField
          label="Stereo pan"
          value={audio.pan ?? 0}
          min={-1}
          max={1}
          step={0.05}
          display={
            Math.abs(audio.pan ?? 0) < 0.03
              ? 'Center'
              : (audio.pan ?? 0) < 0
                ? `L ${Math.round(-(audio.pan ?? 0) * 100)}%`
                : `R ${Math.round((audio.pan ?? 0) * 100)}%`
          }
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ pan: v }, false)}
        />
      </div>

      <div className="border-t border-[#202534] pt-3 space-y-2">
        <span className="text-xs font-medium text-slate-200 block">Speed</span>
        <div className="grid grid-cols-5 gap-1">
          {[0.5, 0.75, 1, 1.5, 2].map((sp) => (
            <button
              key={sp}
              type="button"
              onClick={() => onPatch({ speed: sp })}
              className={`py-1 rounded text-[11px] tabular-nums cursor-pointer ${
                Math.abs(getClipSpeed(audio) - sp) < 0.01
                  ? 'bg-emerald-500 text-slate-950 font-semibold'
                  : 'bg-[#181c26] text-slate-300 hover:bg-[#232938]'
              }`}
            >
              {sp}x
            </button>
          ))}
        </div>
      </div>

      <div className="border-t border-[#202534] pt-3 space-y-2">
        <span className="text-xs font-medium text-slate-200 block">Audio lane</span>
        <div className="grid grid-cols-3 gap-1">
          {[0, 1, 2].map((lane) => (
            <button
              key={lane}
              type="button"
              onClick={() => onPatch({ track: lane })}
              className={`py-1 rounded text-xs cursor-pointer ${
                (audio.track ?? 0) === lane
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-[#181c26] text-slate-400 hover:text-slate-200'
              }`}
            >
              Track A{lane + 1}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function TitleInspector({
  title,
  onPatch,
  onStart,
  onEnd,
}: {
  title: TitleItem;
  onPatch: (patch: Partial<TitleItem>, recordHistory?: boolean) => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  return (
    <div className="space-y-4">
      {/* Text input */}
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-200 block">Title text</label>
        <textarea
          rows={3}
          value={title.text}
          onChange={(e) => onPatch({ text: e.target.value })}
          className="w-full rounded bg-[#0c0e14] border border-[#262c3b] px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-500/60 resize-y"
          placeholder="Enter title..."
        />
      </div>

      {/* Font & Typography */}
      <div className="space-y-2.5 border-t border-[#202534] pt-3">
        <span className="text-xs font-medium text-slate-200 block">Typography</span>
        <select
          value={title.fontFamily || 'Inter'}
          onChange={(e) => onPatch({ fontFamily: e.target.value })}
          className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-slate-100 outline-none focus:border-amber-500/60"
        >
          {AVAILABLE_FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          <select
            value={title.fontWeight ?? 700}
            onChange={(e) => onPatch({ fontWeight: Number.parseInt(e.target.value, 10) })}
            className="flex-1 h-7 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-slate-200 outline-none"
          >
            <option value={400}>Regular</option>
            <option value={500}>Medium</option>
            <option value={600}>Semibold</option>
            <option value={700}>Bold</option>
            <option value={800}>Extra Bold</option>
            <option value={900}>Black</option>
          </select>

          <button
            type="button"
            onClick={() => onPatch({ italic: !title.italic })}
            className={`h-7 px-2.5 rounded text-xs italic cursor-pointer ${
              title.italic
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-[#181c26] text-slate-300'
            }`}
          >
            I
          </button>

          <div className="flex bg-[#181c26] rounded p-0.5">
            {(
              [
                ['left', AlignLeft],
                ['center', AlignCenter],
                ['right', AlignRight],
              ] as const
            ).map(([al, Icon]) => (
              <button
                key={al}
                type="button"
                onClick={() => onPatch({ align: al })}
                className={`p-1 rounded cursor-pointer ${
                  (title.align ?? 'center') === al
                    ? 'bg-amber-500/25 text-amber-300'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        </div>

        <SliderField
          label="Text size"
          value={title.size}
          min={0.025}
          max={0.35}
          step={0.005}
          display={`${Math.round(title.size * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ size: Math.round(v * 1000) / 1000 }, false)}
        />

        {/* Text color */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-400">Text color</span>
            <input
              type="color"
              value={title.color.startsWith('#') ? title.color : '#ffffff'}
              onChange={(e) => onPatch({ color: e.target.value })}
              className="w-6 h-5 rounded bg-transparent border border-[#2d3345] cursor-pointer"
            />
          </div>
          <div className="flex gap-1.5">
            {COLOR_SWATCHES.map((sw) => (
              <button
                key={sw}
                type="button"
                onClick={() => onPatch({ color: sw })}
                style={{ backgroundColor: sw }}
                className={`w-5 h-5 rounded-full border cursor-pointer ${
                  title.color.toLowerCase() === sw.toLowerCase()
                    ? 'border-amber-400 ring-2 ring-amber-400/40'
                    : 'border-white/20'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Style: Background pill, Stroke, Shadow */}
      <div className="space-y-2.5 border-t border-[#202534] pt-3">
        <span className="text-xs font-medium text-slate-200 block">Style & effects</span>
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">Background pill</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onPatch({
                  bgColor: title.bgColor ? null : 'rgba(10, 12, 18, 0.78)',
                })
              }
              className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                title.bgColor ? 'bg-amber-500/20 text-amber-300' : 'bg-[#181c26] text-slate-400'
              }`}
            >
              {title.bgColor ? 'On' : 'Off'}
            </button>
            {title.bgColor && (
              <input
                type="color"
                value={title.bgColor.startsWith('#') ? title.bgColor : '#0a0c12'}
                onChange={(e) => onPatch({ bgColor: e.target.value })}
                className="w-6 h-5 rounded bg-transparent border border-[#2d3345] cursor-pointer"
              />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">Text outline</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onPatch({
                  strokeColor: title.strokeColor ? null : '#000000',
                  strokeWidth: title.strokeWidth ?? 0.08,
                })
              }
              className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
                title.strokeColor ? 'bg-amber-500/20 text-amber-300' : 'bg-[#181c26] text-slate-400'
              }`}
            >
              {title.strokeColor ? 'On' : 'Off'}
            </button>
            {title.strokeColor && (
              <input
                type="color"
                value={title.strokeColor.startsWith('#') ? title.strokeColor : '#000000'}
                onChange={(e) => onPatch({ strokeColor: e.target.value })}
                className="w-6 h-5 rounded bg-transparent border border-[#2d3345] cursor-pointer"
              />
            )}
          </div>
        </div>

        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-400">Drop shadow</span>
          <button
            type="button"
            onClick={() => onPatch({ shadow: !title.shadow })}
            className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${
              title.shadow ? 'bg-amber-500/20 text-amber-300' : 'bg-[#181c26] text-slate-400'
            }`}
          >
            {title.shadow ? 'On' : 'Off'}
          </button>
        </div>

        <SliderField
          label="Opacity"
          value={title.opacity ?? 1}
          min={0.05}
          max={1}
          step={0.02}
          display={`${Math.round((title.opacity ?? 1) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ opacity: v }, false)}
        />
      </div>

      {/* Motion Animation */}
      <div className="space-y-2 border-t border-[#202534] pt-3">
        <span className="text-xs font-medium text-slate-200 block">Animation</span>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['none', 'None'],
              ['fade', 'Fade'],
              ['slideUp', 'Slide Up'],
              ['pop', 'Pop'],
              ['typewriter', 'Typewriter'],
            ] as Array<[TitleAnimation, string]>
          ).map(([anim, label]) => (
            <button
              key={anim}
              type="button"
              onClick={() => onPatch({ animation: anim })}
              className={`py-1 rounded text-[11px] cursor-pointer ${
                (title.animation ?? 'none') === anim
                  ? 'bg-violet-500/25 text-violet-200 border border-violet-500/45'
                  : 'bg-[#181c26] text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Position Quick-Align Grid */}
      <div className="space-y-2 border-t border-[#202534] pt-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-200">Position</span>
          <span className="text-[11px] text-slate-400 tabular-nums font-mono-code">
            {Math.round(title.x * 100)}%, {Math.round(title.y * 100)}%
          </span>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {[
            ['TL', 0.2, 0.16],
            ['TC', 0.5, 0.16],
            ['TR', 0.8, 0.16],
            ['ML', 0.2, 0.5],
            ['Center', 0.5, 0.5],
            ['MR', 0.8, 0.5],
            ['BL', 0.2, 0.84],
            ['Lower', 0.5, 0.84],
            ['BR', 0.8, 0.84],
          ].map(([label, px, py]) => (
            <button
              key={String(label)}
              type="button"
              onClick={() => onPatch({ x: Number(px), y: Number(py) })}
              className="py-1 rounded bg-[#181c26] hover:bg-[#232938] text-[11px] text-slate-300 cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function OverlayInspector({
  overlay,
  mediaName,
  hasAudio,
  onPatch,
  onStart,
  onEnd,
}: {
  overlay: OverlayClip;
  mediaName: string;
  hasAudio: boolean;
  onPatch: (patch: Partial<OverlayClip>, recordHistory?: boolean) => void;
  onStart: () => void;
  onEnd: () => void;
}) {
  const dur = getClipDuration(overlay);
  return (
    <div className="space-y-4">
      <div className="p-2.5 rounded-md bg-[#171b24] border border-[#242a38]">
        <div className="text-xs font-medium text-cyan-300 truncate">{mediaName}</div>
        <div className="text-[11px] text-slate-400 tabular-nums mt-0.5">
          Start {overlay.start.toFixed(2)}s · Length {dur.toFixed(2)}s
        </div>
      </div>

      <div className="space-y-2.5">
        <span className="text-xs font-medium text-slate-200 block">Picture-in-picture layout</span>
        <SliderField
          label="Center X"
          value={overlay.x}
          min={0.05}
          max={0.95}
          step={0.01}
          display={`${Math.round(overlay.x * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ x: v }, false)}
        />
        <SliderField
          label="Center Y"
          value={overlay.y}
          min={0.05}
          max={0.95}
          step={0.01}
          display={`${Math.round(overlay.y * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ y: v }, false)}
        />
        <SliderField
          label="Width"
          value={overlay.width}
          min={0.1}
          max={1}
          step={0.01}
          display={`${Math.round(overlay.width * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ width: v }, false)}
        />
        <SliderField
          label="Height"
          value={overlay.height}
          min={0.1}
          max={1}
          step={0.01}
          display={`${Math.round(overlay.height * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ height: v }, false)}
        />
        <SliderField
          label="Opacity"
          value={overlay.opacity ?? 1}
          min={0.05}
          max={1}
          step={0.02}
          display={`${Math.round((overlay.opacity ?? 1) * 100)}%`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ opacity: v }, false)}
        />
        <SliderField
          label="Fade in"
          value={overlay.fadeIn ?? 0}
          min={0}
          max={Math.min(3, dur)}
          step={0.05}
          display={`${(overlay.fadeIn ?? 0).toFixed(2)}s`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ fadeIn: v }, false)}
        />
        <SliderField
          label="Fade out"
          value={overlay.fadeOut ?? 0}
          min={0}
          max={Math.min(3, dur)}
          step={0.05}
          display={`${(overlay.fadeOut ?? 0).toFixed(2)}s`}
          onStart={onStart}
          onEnd={onEnd}
          onChange={(v) => onPatch({ fadeOut: v }, false)}
        />
        {hasAudio && (
          <SliderField
            label="Overlay volume"
            value={overlay.volume ?? 0}
            min={0}
            max={2}
            step={0.02}
            display={`${Math.round((overlay.volume ?? 0) * 100)}%`}
            onStart={onStart}
            onEnd={onEnd}
            onChange={(v) => onPatch({ volume: v, muted: v === 0 }, false)}
          />
        )}
      </div>

      <div className="border-t border-[#202534] pt-3">
        <span className="text-xs font-medium text-slate-200 block mb-2">Quick PiP presets</span>
        <div className="grid grid-cols-2 gap-1.5">
          {[
            ['Top Right', 0.78, 0.24, 0.34, 0.34],
            ['Bottom Right', 0.78, 0.76, 0.34, 0.34],
            ['Top Left', 0.22, 0.24, 0.34, 0.34],
            ['Full B-Roll', 0.5, 0.5, 1, 1],
          ].map(([lbl, x, y, w, h]) => (
            <button
              key={String(lbl)}
              type="button"
              onClick={() => onPatch({ x: Number(x), y: Number(y), width: Number(w), height: Number(h) })}
              className="py-1.5 rounded bg-[#181c26] hover:bg-[#232938] text-[11px] text-slate-300 cursor-pointer"
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
