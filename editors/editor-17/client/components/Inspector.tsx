import React, { useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  FlipHorizontal,
  FlipVertical,
  Music,
  RotateCcw,
  Sliders,
  Sparkles,
  Type,
  Unlink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { COLOR_PRESETS } from '../../shared/colorPresets.ts';
import { getClipEnd, getClipSpeed, getClipTimelineDuration, getProjectDuration, roundTime } from '../../shared/time.ts';
import type {
  AudioClipItem,
  ClipItem,
  FitMode,
  OverlayClipItem,
  TitleAnimation,
  TitleFontFamily,
  TitleItem,
  TransitionType,
} from '../../shared/types.ts';
import { useEditorStore } from '../store/editorStore.ts';

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display?: string;
  onStart?: () => void;
  onChange: (v: number) => void;
  onEnd?: () => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  value,
  min,
  max,
  step,
  display,
  onStart,
  onChange,
  onEnd,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-slate-400">{label}</span>
      <span className="font-mono-code text-slate-200">{display ?? value.toFixed(2)}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onMouseDown={onStart}
      onTouchStart={onStart}
      onChange={(e) => onChange(Number(e.target.value))}
      onMouseUp={onEnd}
      onTouchEnd={onEnd}
      className="studio-slider w-full"
    />
  </div>
);

const COLOR_SWATCHES = [
  '#ffffff',
  '#facc15',
  '#f59e0b',
  '#ef4444',
  '#ec4899',
  '#38bdf8',
  '#34d399',
  '#000000',
];

const FONTS: TitleFontFamily[] = [
  'Inter',
  'Montserrat',
  'Oswald',
  'Playfair Display',
  'JetBrains Mono',
];

const ANIMATIONS: Array<{ value: TitleAnimation; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'fade', label: 'Fade' },
  { value: 'pop', label: 'Pop Bounce' },
  { value: 'slideUp', label: 'Slide Up' },
  { value: 'slideDown', label: 'Slide Down' },
  { value: 'slideLeft', label: 'Slide Left' },
  { value: 'slideRight', label: 'Slide Right' },
  { value: 'typewriter', label: 'Typewriter' },
];

const TRANSITION_OPTIONS: Array<{ value: TransitionType | ''; label: string }> = [
  { value: '', label: 'None (Hard Cut)' },
  { value: 'crossfade', label: 'Crossfade' },
  { value: 'fadeblack', label: 'Dip to Black' },
  { value: 'wipeleft', label: 'Wipe Left' },
  { value: 'wiperight', label: 'Wipe Right' },
  { value: 'wipeup', label: 'Wipe Up' },
  { value: 'wipedown', label: 'Wipe Down' },
  { value: 'slideleft', label: 'Slide Left' },
  { value: 'slideright', label: 'Slide Right' },
];

export const Inspector: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const mediaById = useEditorStore((s) => s.mediaById);
  const selection = useEditorStore((s) => s.selection);

  const beginGesture = useEditorStore((s) => s.beginGesture);
  const endGesture = useEditorStore((s) => s.endGesture);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateOverlay = useEditorStore((s) => s.updateOverlay);
  const updateAudio = useEditorStore((s) => s.updateAudio);
  const updateTitle = useEditorStore((s) => s.updateTitle);
  const updateProjectMeta = useEditorStore((s) => s.updateProjectMeta);
  const detachAudioFromClip = useEditorStore((s) => s.detachAudioFromClip);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);

  const [clipTab, setClipTab] = useState<'basic' | 'audio' | 'color' | 'fx'>('basic');

  if (!project) return null;

  const selectedClip: ClipItem | null =
    selection?.kind === 'clip' ? project.clips.find((c) => c.id === selection.id) ?? null : null;
  const selectedOverlay: OverlayClipItem | null =
    selection?.kind === 'overlay'
      ? (project.overlays ?? []).find((o) => o.id === selection.id) ?? null
      : null;
  const selectedAudio: AudioClipItem | null =
    selection?.kind === 'audio' ? project.audio.find((a) => a.id === selection.id) ?? null : null;
  const selectedTitle: TitleItem | null =
    selection?.kind === 'title' ? project.titles.find((t) => t.id === selection.id) ?? null : null;

  // =========================================================================
  // 1. VIDEO / IMAGE CLIP OR V2 OVERLAY INSPECTOR
  // =========================================================================
  if (selectedClip || selectedOverlay) {
    const isOverlay = Boolean(selectedOverlay);
    const item = (selectedOverlay ?? selectedClip)!;
    const media = mediaById.get(item.mediaId);
    const dur = getClipTimelineDuration(item);
    const speed = getClipSpeed(item);
    const tr = item.transform ?? {};
    const color = item.color ?? {};
    const kb = item.kenBurns ?? {
      enabled: false,
      startScale: 1,
      endScale: 1.16,
      startX: 0,
      startY: 0,
      endX: 0,
      endY: 0,
    };

    const patchItem = (
      patch: Partial<ClipItem & OverlayClipItem>,
      live = false,
      label = 'Edit clip'
    ) => {
      if (isOverlay) updateOverlay(item.id, patch, live, label);
      else updateClip(item.id, patch, live, label);
    };

    // Check if adjacent to previous V1 clip (for transitionIn)
    let hasPrevAdjacent = false;
    if (!isOverlay) {
      const sorted = [...project.clips].sort((a, b) => a.start - b.start);
      const idx = sorted.findIndex((c) => c.id === item.id);
      if (idx > 0) {
        const prevEnd = getClipEnd(sorted[idx - 1]);
        hasPrevAdjacent = Math.abs(item.start - prevEnd) < 0.05;
      }
    }

    return (
      <aside className="h-full bg-[#13161c] border-l border-[#232936] flex flex-col select-none min-w-0">
        <div className="px-3 py-2.5 border-b border-[#232936] bg-[#101319] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {item.label || media?.name || 'Clip'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono-code">
              {isOverlay ? 'Overlay V2' : 'Main Track V1'} · {dur.toFixed(2)}s
              {media?.width ? ` · ${media.width}×${media.height}` : ''}
            </div>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex border-b border-[#232936] bg-[#101319] px-1 pt-1 gap-0.5 shrink-0">
          {(
            [
              ['basic', 'Transform'],
              ['audio', 'Audio'],
              ['color', 'Color'],
              ['fx', isOverlay ? 'Key / FX' : 'Trans / FX'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setClipTab(id)}
              className={`flex-1 py-1.5 text-[11px] font-medium rounded-t transition-colors cursor-pointer ${
                clipTab === id
                  ? 'bg-[#13161c] text-amber-400 border-t border-x border-[#232936]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {clipTab === 'basic' && (
            <>
              {/* Speed */}
              {media?.type === 'video' && (
                <div className="space-y-2 pb-3 border-b border-[#202633]">
                  <SliderRow
                    label="Playback Speed"
                    value={speed}
                    min={0.25}
                    max={4}
                    step={0.05}
                    display={`${speed.toFixed(2)}×`}
                    onStart={() => beginGesture('Change speed')}
                    onChange={(v) => patchItem({ speed: roundTime(v) }, true)}
                    onEnd={endGesture}
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {[0.5, 1, 1.5, 2, 3].map((sp) => (
                      <button
                        key={sp}
                        type="button"
                        onClick={() => patchItem({ speed: sp }, false, `Set speed ${sp}×`)}
                        className={`py-1 rounded text-[11px] font-mono-code transition-colors cursor-pointer ${
                          Math.abs(speed - sp) < 0.02
                            ? 'bg-amber-500 text-[#0c0e12] font-semibold'
                            : 'bg-[#1a1f2a] text-slate-300 hover:bg-[#232a38]'
                        }`}
                      >
                        {sp}×
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Image Duration quick edit */}
              {media?.type === 'image' && (
                <div className="space-y-1.5 pb-3 border-b border-[#202633]">
                  <SliderRow
                    label="Image Duration"
                    value={item.out}
                    min={0.2}
                    max={60}
                    step={0.1}
                    display={`${item.out.toFixed(1)}s`}
                    onStart={() => beginGesture('Resize image duration')}
                    onChange={(v) => patchItem({ out: roundTime(v) }, true)}
                    onEnd={endGesture}
                  />
                </div>
              )}

              {/* Transform */}
              <div className="space-y-3 pb-3 border-b border-[#202633]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-200">Frame & Transform</span>
                  <button
                    type="button"
                    onClick={() =>
                      patchItem(
                        {
                          transform: {
                            fit: 'contain',
                            scale: isOverlay ? 0.45 : 1,
                            x: 0,
                            y: 0,
                            rotation: 0,
                            flipH: false,
                            flipV: false,
                            opacity: 1,
                          },
                        },
                        false,
                        'Reset transform'
                      )
                    }
                    className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-400 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                </div>

                {/* Fit mode */}
                <div className="grid grid-cols-3 gap-1">
                  {(['contain', 'cover', 'fill'] as FitMode[]).map((fit) => (
                    <button
                      key={fit}
                      type="button"
                      onClick={() =>
                        patchItem(
                          { transform: { ...tr, fit } },
                          false,
                          `Set fit mode ${fit}`
                        )
                      }
                      className={`py-1 rounded text-[11px] capitalize cursor-pointer ${
                        (tr.fit ?? 'contain') === fit
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                          : 'bg-[#1a1f2a] text-slate-400 hover:text-white border border-transparent'
                      }`}
                    >
                      {fit}
                    </button>
                  ))}
                </div>

                <SliderRow
                  label="Scale"
                  value={tr.scale ?? 1}
                  min={0.1}
                  max={3}
                  step={0.01}
                  display={`${Math.round((tr.scale ?? 1) * 100)}%`}
                  onStart={() => beginGesture('Scale clip')}
                  onChange={(v) => patchItem({ transform: { ...tr, scale: roundTime(v) } }, true)}
                  onEnd={endGesture}
                />

                <div className="grid grid-cols-2 gap-2.5">
                  <SliderRow
                    label="Position X"
                    value={tr.x ?? 0}
                    min={-1}
                    max={1}
                    step={0.01}
                    display={`${Math.round((tr.x ?? 0) * 100)}%`}
                    onStart={() => beginGesture('Move clip')}
                    onChange={(v) => patchItem({ transform: { ...tr, x: roundTime(v) } }, true)}
                    onEnd={endGesture}
                  />
                  <SliderRow
                    label="Position Y"
                    value={tr.y ?? 0}
                    min={-1}
                    max={1}
                    step={0.01}
                    display={`${Math.round((tr.y ?? 0) * 100)}%`}
                    onStart={() => beginGesture('Move clip')}
                    onChange={(v) => patchItem({ transform: { ...tr, y: roundTime(v) } }, true)}
                    onEnd={endGesture}
                  />
                </div>

                <SliderRow
                  label="Rotation"
                  value={tr.rotation ?? 0}
                  min={-180}
                  max={180}
                  step={1}
                  display={`${Math.round(tr.rotation ?? 0)}°`}
                  onStart={() => beginGesture('Rotate clip')}
                  onChange={(v) => patchItem({ transform: { ...tr, rotation: v } }, true)}
                  onEnd={endGesture}
                />

                <SliderRow
                  label="Opacity"
                  value={tr.opacity ?? 1}
                  min={0}
                  max={1}
                  step={0.01}
                  display={`${Math.round((tr.opacity ?? 1) * 100)}%`}
                  onStart={() => beginGesture('Adjust opacity')}
                  onChange={(v) => patchItem({ transform: { ...tr, opacity: roundTime(v) } }, true)}
                  onEnd={endGesture}
                />

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      patchItem({ transform: { ...tr, flipH: !tr.flipH } }, false, 'Flip horizontal')
                    }
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded text-xs cursor-pointer ${
                      tr.flipH
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                        : 'bg-[#1a1f2a] text-slate-300 hover:bg-[#232b3b]'
                    }`}
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" />
                    Flip H
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      patchItem({ transform: { ...tr, flipV: !tr.flipV } }, false, 'Flip vertical')
                    }
                    className={`flex items-center justify-center gap-1.5 py-1.5 rounded text-xs cursor-pointer ${
                      tr.flipV
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                        : 'bg-[#1a1f2a] text-slate-300 hover:bg-[#232b3b]'
                    }`}
                  >
                    <FlipVertical className="w-3.5 h-3.5" />
                    Flip V
                  </button>
                </div>
              </div>

              {/* Fades */}
              <div className="space-y-3">
                <span className="text-xs font-medium text-slate-200">Video & Audio Fades</span>
                <SliderRow
                  label="Fade In"
                  value={item.fadeIn}
                  min={0}
                  max={Math.min(10, dur)}
                  step={0.05}
                  display={`${item.fadeIn.toFixed(2)}s`}
                  onStart={() => beginGesture('Adjust fade in')}
                  onChange={(v) => patchItem({ fadeIn: roundTime(v) }, true)}
                  onEnd={endGesture}
                />
                <SliderRow
                  label="Fade Out"
                  value={item.fadeOut}
                  min={0}
                  max={Math.min(10, dur)}
                  step={0.05}
                  display={`${item.fadeOut.toFixed(2)}s`}
                  onStart={() => beginGesture('Adjust fade out')}
                  onChange={(v) => patchItem({ fadeOut: roundTime(v) }, true)}
                  onEnd={endGesture}
                />
              </div>
            </>
          )}

          {clipTab === 'audio' && (
            <div className="space-y-4">
              {!media?.hasAudio ? (
                <div className="text-xs text-slate-500 bg-[#101319] border border-[#232936] rounded-lg p-3">
                  This clip does not contain an audio stream.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-200">Clip Audio</span>
                    <button
                      type="button"
                      onClick={() =>
                        patchItem({ muted: !item.muted }, false, item.muted ? 'Unmute clip' : 'Mute clip')
                      }
                      className={`flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer ${
                        item.muted
                          ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                          : 'bg-[#1a1f2a] text-slate-300 hover:text-white'
                      }`}
                    >
                      {item.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      {item.muted ? 'Muted' : 'Active'}
                    </button>
                  </div>

                  <SliderRow
                    label="Volume (0–200%)"
                    value={item.volume}
                    min={0}
                    max={2}
                    step={0.01}
                    display={`${Math.round(item.volume * 100)}%`}
                    onStart={() => beginGesture('Adjust volume')}
                    onChange={(v) => patchItem({ volume: roundTime(v), muted: false }, true)}
                    onEnd={endGesture}
                  />

                  <SliderRow
                    label="Fade In"
                    value={item.fadeIn}
                    min={0}
                    max={Math.min(10, dur)}
                    step={0.05}
                    display={`${item.fadeIn.toFixed(2)}s`}
                    onStart={() => beginGesture('Adjust fade in')}
                    onChange={(v) => patchItem({ fadeIn: roundTime(v) }, true)}
                    onEnd={endGesture}
                  />

                  <SliderRow
                    label="Fade Out"
                    value={item.fadeOut}
                    min={0}
                    max={Math.min(10, dur)}
                    step={0.05}
                    display={`${item.fadeOut.toFixed(2)}s`}
                    onStart={() => beginGesture('Adjust fade out')}
                    onChange={(v) => patchItem({ fadeOut: roundTime(v) }, true)}
                    onEnd={endGesture}
                  />

                  {!isOverlay && (
                    <button
                      type="button"
                      onClick={() => detachAudioFromClip(item.id)}
                      className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#1c2330] hover:bg-[#252e40] border border-[#2d384c] text-xs text-slate-200 transition-colors cursor-pointer"
                    >
                      <Unlink className="w-3.5 h-3.5 text-emerald-400" />
                      Detach Audio to Audio Track
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {clipTab === 'color' && (
            <div className="space-y-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Color Grading</span>
                <button
                  type="button"
                  onClick={() =>
                    patchItem({ color: { ...COLOR_PRESETS[0].grade } }, false, 'Reset color grade')
                  }
                  className="flex items-center gap-1 text-[11px] text-slate-400 hover:text-amber-400 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {COLOR_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => patchItem({ color: { ...p.grade } }, false, `Color look: ${p.name}`)}
                    className={`p-1 rounded border text-[10px] truncate cursor-pointer ${
                      color.preset === p.id
                        ? 'border-amber-500 bg-amber-500/15 text-amber-200'
                        : 'border-[#252c38] bg-[#171b24] text-slate-400 hover:text-white'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>

              <SliderRow
                label="Brightness"
                value={color.brightness ?? 0}
                min={-0.5}
                max={0.5}
                step={0.01}
                display={`${(color.brightness ?? 0) >= 0 ? '+' : ''}${Math.round((color.brightness ?? 0) * 100)}`}
                onStart={() => beginGesture('Adjust brightness')}
                onChange={(v) => patchItem({ color: { ...color, preset: 'custom', brightness: roundTime(v) } }, true)}
                onEnd={endGesture}
              />
              <SliderRow
                label="Contrast"
                value={color.contrast ?? 1}
                min={0.5}
                max={2}
                step={0.02}
                display={`${Math.round((color.contrast ?? 1) * 100)}%`}
                onStart={() => beginGesture('Adjust contrast')}
                onChange={(v) => patchItem({ color: { ...color, preset: 'custom', contrast: roundTime(v) } }, true)}
                onEnd={endGesture}
              />
              <SliderRow
                label="Saturation"
                value={color.saturation ?? 1}
                min={0}
                max={2.5}
                step={0.02}
                display={`${Math.round((color.saturation ?? 1) * 100)}%`}
                onStart={() => beginGesture('Adjust saturation')}
                onChange={(v) => patchItem({ color: { ...color, preset: 'custom', saturation: roundTime(v) } }, true)}
                onEnd={endGesture}
              />
              <SliderRow
                label="Temperature"
                value={color.temperature ?? 0}
                min={-1}
                max={1}
                step={0.02}
                display={`${(color.temperature ?? 0) >= 0 ? '+' : ''}${Math.round((color.temperature ?? 0) * 100)}`}
                onStart={() => beginGesture('Adjust temperature')}
                onChange={(v) => patchItem({ color: { ...color, preset: 'custom', temperature: roundTime(v) } }, true)}
                onEnd={endGesture}
              />
              <SliderRow
                label="Gaussian Blur"
                value={color.blur ?? 0}
                min={0}
                max={18}
                step={0.2}
                display={`${(color.blur ?? 0).toFixed(1)}px`}
                onStart={() => beginGesture('Adjust blur')}
                onChange={(v) => patchItem({ color: { ...color, preset: 'custom', blur: roundTime(v) } }, true)}
                onEnd={endGesture}
              />
              <SliderRow
                label="Vignette"
                value={color.vignette ?? 0}
                min={0}
                max={1}
                step={0.02}
                display={`${Math.round((color.vignette ?? 0) * 100)}%`}
                onStart={() => beginGesture('Adjust vignette')}
                onChange={(v) => patchItem({ color: { ...color, preset: 'custom', vignette: roundTime(v) } }, true)}
                onEnd={endGesture}
              />
            </div>
          )}

          {clipTab === 'fx' && (
            <div className="space-y-4">
              {/* Transition In (V1 only) */}
              {!isOverlay && selectedClip && (
                <div className="space-y-2.5 pb-3 border-b border-[#202633]">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    Incoming Transition
                  </div>
                  {!hasPrevAdjacent ? (
                    <div className="text-[11px] text-slate-500">
                      Place this clip directly adjacent to a previous clip on V1 to apply a transition.
                    </div>
                  ) : (
                    <>
                      <select
                        value={selectedClip.transitionIn?.type ?? ''}
                        onChange={(e) => {
                          const val = e.target.value as TransitionType | '';
                          patchItem(
                            {
                              transitionIn: val
                                ? { type: val, duration: selectedClip.transitionIn?.duration ?? 0.6 }
                                : null,
                            },
                            false,
                            val ? `Set transition ${val}` : 'Remove transition'
                          );
                        }}
                        className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2.5 py-1.5 text-xs text-white outline-none"
                      >
                        {TRANSITION_OPTIONS.map((opt) => (
                          <option key={opt.label} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>

                      {selectedClip.transitionIn && (
                        <SliderRow
                          label="Transition Duration"
                          value={selectedClip.transitionIn.duration}
                          min={0.1}
                          max={Math.min(3, dur * 0.8)}
                          step={0.05}
                          display={`${selectedClip.transitionIn.duration.toFixed(2)}s`}
                          onStart={() => beginGesture('Adjust transition duration')}
                          onChange={(v) =>
                            patchItem(
                              {
                                transitionIn: {
                                  ...selectedClip.transitionIn!,
                                  duration: roundTime(v),
                                },
                              },
                              true
                            )
                          }
                          onEnd={endGesture}
                        />
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Chroma Key Green Screen (V2 Overlay) */}
              {isOverlay && selectedOverlay && (
                <div className="space-y-3 pb-3 border-b border-[#202633]">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-200">Chroma Key (Green Screen)</span>
                    <input
                      type="checkbox"
                      checked={Boolean(selectedOverlay.chromaKey?.enabled)}
                      onChange={(e) =>
                        patchItem(
                          {
                            chromaKey: {
                              enabled: e.target.checked,
                              color: selectedOverlay.chromaKey?.color ?? '#00ff00',
                              similarity: selectedOverlay.chromaKey?.similarity ?? 0.25,
                              blend: selectedOverlay.chromaKey?.blend ?? 0.1,
                            },
                          },
                          false,
                          'Toggle chroma key'
                        )
                      }
                      className="accent-amber-500 cursor-pointer"
                    />
                  </div>
                  {selectedOverlay.chromaKey?.enabled && (
                    <>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">Key Color</span>
                        <input
                          type="color"
                          value={selectedOverlay.chromaKey.color}
                          onChange={(e) =>
                            patchItem(
                              { chromaKey: { ...selectedOverlay.chromaKey!, color: e.target.value } },
                              false,
                              'Change key color'
                            )
                          }
                          className="w-8 h-6 rounded border border-[#2a3242] bg-transparent cursor-pointer"
                        />
                      </div>
                      <SliderRow
                        label="Similarity"
                        value={selectedOverlay.chromaKey.similarity}
                        min={0.02}
                        max={0.7}
                        step={0.01}
                        onStart={() => beginGesture('Adjust chroma key')}
                        onChange={(v) =>
                          patchItem(
                            { chromaKey: { ...selectedOverlay.chromaKey!, similarity: roundTime(v) } },
                            true
                          )
                        }
                        onEnd={endGesture}
                      />
                      <SliderRow
                        label="Edge Blend"
                        value={selectedOverlay.chromaKey.blend}
                        min={0}
                        max={0.4}
                        step={0.01}
                        onStart={() => beginGesture('Adjust chroma blend')}
                        onChange={(v) =>
                          patchItem(
                            { chromaKey: { ...selectedOverlay.chromaKey!, blend: roundTime(v) } },
                            true
                          )
                        }
                        onEnd={endGesture}
                      />
                    </>
                  )}
                </div>
              )}

              {/* Ken Burns Motion (V1 clips/images) */}
              {!isOverlay && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-200">Ken Burns Zoom & Pan</span>
                    <input
                      type="checkbox"
                      checked={Boolean(kb.enabled)}
                      onChange={(e) =>
                        patchItem(
                          { kenBurns: { ...kb, enabled: e.target.checked } },
                          false,
                          'Toggle Ken Burns'
                        )
                      }
                      className="accent-amber-500 cursor-pointer"
                    />
                  </div>
                  {kb.enabled && (
                    <>
                      <SliderRow
                        label="Start Zoom"
                        value={kb.startScale}
                        min={1}
                        max={2}
                        step={0.02}
                        display={`${Math.round(kb.startScale * 100)}%`}
                        onStart={() => beginGesture('Adjust Ken Burns')}
                        onChange={(v) => patchItem({ kenBurns: { ...kb, startScale: roundTime(v) } }, true)}
                        onEnd={endGesture}
                      />
                      <SliderRow
                        label="End Zoom"
                        value={kb.endScale}
                        min={1}
                        max={2}
                        step={0.02}
                        display={`${Math.round(kb.endScale * 100)}%`}
                        onStart={() => beginGesture('Adjust Ken Burns')}
                        onChange={(v) => patchItem({ kenBurns: { ...kb, endScale: roundTime(v) } }, true)}
                        onEnd={endGesture}
                      />
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>
    );
  }

  // =========================================================================
  // 2. AUDIO CLIP INSPECTOR
  // =========================================================================
  if (selectedAudio) {
    const media = mediaById.get(selectedAudio.mediaId);
    const dur = getClipTimelineDuration(selectedAudio);
    const speed = getClipSpeed(selectedAudio);
    const eq = selectedAudio.eq ?? {};

    return (
      <aside className="h-full bg-[#13161c] border-l border-[#232936] flex flex-col select-none min-w-0">
        <div className="px-3 py-2.5 border-b border-[#232936] bg-[#101319] flex items-center gap-2 shrink-0">
          <Music className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {selectedAudio.label || media?.name || 'Audio Clip'}
            </div>
            <div className="text-[11px] text-slate-500 font-mono-code">
              Track A{(selectedAudio.track ?? 0) + 1} · {dur.toFixed(2)}s
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-200">Level & Mute</span>
            <button
              type="button"
              onClick={() =>
                updateAudio(
                  selectedAudio.id,
                  { muted: !selectedAudio.muted },
                  false,
                  selectedAudio.muted ? 'Unmute audio' : 'Mute audio'
                )
              }
              className={`flex items-center gap-1 px-2 py-1 rounded text-xs cursor-pointer ${
                selectedAudio.muted
                  ? 'bg-red-500/20 text-red-300 border border-red-500/40'
                  : 'bg-[#1a1f2a] text-slate-300'
              }`}
            >
              {selectedAudio.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              {selectedAudio.muted ? 'Muted' : 'Active'}
            </button>
          </div>

          <SliderRow
            label="Volume (0–200%)"
            value={selectedAudio.volume}
            min={0}
            max={2}
            step={0.01}
            display={`${Math.round(selectedAudio.volume * 100)}%`}
            onStart={() => beginGesture('Adjust audio volume')}
            onChange={(v) => updateAudio(selectedAudio.id, { volume: roundTime(v), muted: false }, true)}
            onEnd={endGesture}
          />

          <div className="grid grid-cols-4 gap-1">
            {[
              { label: 'BG Music', v: 0.2 },
              { label: 'Soft', v: 0.5 },
              { label: '100%', v: 1.0 },
              { label: 'Boost', v: 1.5 },
            ].map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => updateAudio(selectedAudio.id, { volume: p.v, muted: false }, false, 'Set volume')}
                className="py-1 rounded bg-[#1a1f2a] hover:bg-[#232b3a] text-[10px] text-slate-300 cursor-pointer"
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="space-y-3 pt-2 border-t border-[#202633]">
            <span className="text-xs font-medium text-slate-200">Fades</span>
            <SliderRow
              label="Fade In"
              value={selectedAudio.fadeIn}
              min={0}
              max={Math.min(15, dur)}
              step={0.05}
              display={`${selectedAudio.fadeIn.toFixed(2)}s`}
              onStart={() => beginGesture('Adjust audio fade in')}
              onChange={(v) => updateAudio(selectedAudio.id, { fadeIn: roundTime(v) }, true)}
              onEnd={endGesture}
            />
            <SliderRow
              label="Fade Out"
              value={selectedAudio.fadeOut}
              min={0}
              max={Math.min(15, dur)}
              step={0.05}
              display={`${selectedAudio.fadeOut.toFixed(2)}s`}
              onStart={() => beginGesture('Adjust audio fade out')}
              onChange={(v) => updateAudio(selectedAudio.id, { fadeOut: roundTime(v) }, true)}
              onEnd={endGesture}
            />
          </div>

          <div className="space-y-3 pt-2 border-t border-[#202633]">
            <SliderRow
              label="Speed"
              value={speed}
              min={0.5}
              max={2}
              step={0.05}
              display={`${speed.toFixed(2)}×`}
              onStart={() => beginGesture('Change audio speed')}
              onChange={(v) => updateAudio(selectedAudio.id, { speed: roundTime(v) }, true)}
              onEnd={endGesture}
            />
            <SliderRow
              label="Stereo Pan"
              value={selectedAudio.pan ?? 0}
              min={-1}
              max={1}
              step={0.05}
              display={
                Math.abs(selectedAudio.pan ?? 0) < 0.02
                  ? 'Center'
                  : (selectedAudio.pan ?? 0) < 0
                    ? `L ${Math.round(Math.abs(selectedAudio.pan ?? 0) * 100)}%`
                    : `R ${Math.round((selectedAudio.pan ?? 0) * 100)}%`
              }
              onStart={() => beginGesture('Adjust stereo pan')}
              onChange={(v) => updateAudio(selectedAudio.id, { pan: roundTime(v) }, true)}
              onEnd={endGesture}
            />
          </div>

          {/* 3-Band EQ */}
          <div className="space-y-3 pt-2 border-t border-[#202633]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">3-Band EQ</span>
              <button
                type="button"
                onClick={() => updateAudio(selectedAudio.id, { eq: { low: 0, mid: 0, high: 0 } }, false, 'Reset EQ')}
                className="text-[11px] text-slate-400 hover:text-amber-400 cursor-pointer"
              >
                Reset
              </button>
            </div>
            <SliderRow
              label="Low (120Hz)"
              value={eq.low ?? 0}
              min={-12}
              max={12}
              step={0.5}
              display={`${(eq.low ?? 0) >= 0 ? '+' : ''}${(eq.low ?? 0).toFixed(1)} dB`}
              onStart={() => beginGesture('Adjust EQ')}
              onChange={(v) => updateAudio(selectedAudio.id, { eq: { ...eq, low: v } }, true)}
              onEnd={endGesture}
            />
            <SliderRow
              label="Mid (1kHz)"
              value={eq.mid ?? 0}
              min={-12}
              max={12}
              step={0.5}
              display={`${(eq.mid ?? 0) >= 0 ? '+' : ''}${(eq.mid ?? 0).toFixed(1)} dB`}
              onStart={() => beginGesture('Adjust EQ')}
              onChange={(v) => updateAudio(selectedAudio.id, { eq: { ...eq, mid: v } }, true)}
              onEnd={endGesture}
            />
            <SliderRow
              label="High (6kHz)"
              value={eq.high ?? 0}
              min={-12}
              max={12}
              step={0.5}
              display={`${(eq.high ?? 0) >= 0 ? '+' : ''}${(eq.high ?? 0).toFixed(1)} dB`}
              onStart={() => beginGesture('Adjust EQ')}
              onChange={(v) => updateAudio(selectedAudio.id, { eq: { ...eq, high: v } }, true)}
              onEnd={endGesture}
            />
          </div>
        </div>
      </aside>
    );
  }

  // =========================================================================
  // 3. TITLE INSPECTOR
  // =========================================================================
  if (selectedTitle) {
    const t = selectedTitle;
    const dur = Math.max(0.05, t.end - t.start);

    return (
      <aside className="h-full bg-[#13161c] border-l border-[#232936] flex flex-col select-none min-w-0">
        <div className="px-3 py-2.5 border-b border-[#232936] bg-[#101319] flex items-center gap-2 shrink-0">
          <Type className="w-4 h-4 text-rose-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">Title Inspector</div>
            <div className="text-[11px] text-slate-500 font-mono-code">
              {t.start.toFixed(2)}s → {t.end.toFixed(2)}s ({dur.toFixed(2)}s)
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-3 space-y-4">
          {/* Text content */}
          <div className="space-y-1.5">
            <label className="text-[11px] text-slate-400">Text</label>
            <textarea
              rows={3}
              value={t.text}
              onChange={(e) => updateTitle(t.id, { text: e.target.value }, false, 'Edit title text')}
              className="w-full bg-[#0e1116] border border-[#2a3242] focus:border-amber-500 rounded-lg px-2.5 py-2 text-xs text-white outline-none resize-y"
              placeholder="Enter title text..."
            />
          </div>

          {/* Font family, weight, align */}
          <div className="space-y-2.5 pb-3 border-b border-[#202633]">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Font</label>
                <select
                  value={t.fontFamily ?? 'Inter'}
                  onChange={(e) =>
                    updateTitle(t.id, { fontFamily: e.target.value as TitleFontFamily }, false, 'Change font')
                  }
                  className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2 py-1.5 text-xs text-white outline-none"
                >
                  {FONTS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Weight</label>
                <select
                  value={t.fontWeight ?? '700'}
                  onChange={(e) => updateTitle(t.id, { fontWeight: e.target.value }, false, 'Change weight')}
                  className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2 py-1.5 text-xs text-white outline-none"
                >
                  <option value="400">Regular</option>
                  <option value="600">Semibold</option>
                  <option value="700">Bold</option>
                  <option value="900">Black</option>
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {(['left', 'center', 'right'] as const).map((align) => (
                <button
                  key={align}
                  type="button"
                  onClick={() => updateTitle(t.id, { align }, false, 'Change alignment')}
                  className={`flex-1 flex items-center justify-center py-1.5 rounded cursor-pointer ${
                    (t.align ?? 'center') === align
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                      : 'bg-[#1a1f2a] text-slate-400 hover:text-white'
                  }`}
                >
                  {align === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
                  {align === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
                  {align === 'right' && <AlignRight className="w-3.5 h-3.5" />}
                </button>
              ))}
              <button
                type="button"
                onClick={() =>
                  updateTitle(
                    t.id,
                    { fontStyle: t.fontStyle === 'italic' ? 'normal' : 'italic' },
                    false,
                    'Toggle italic'
                  )
                }
                className={`px-3 py-1.5 rounded text-xs italic font-serif cursor-pointer ${
                  t.fontStyle === 'italic'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                    : 'bg-[#1a1f2a] text-slate-400 hover:text-white'
                }`}
              >
                I
              </button>
            </div>

            <SliderRow
              label="Text Size"
              value={t.size}
              min={0.02}
              max={0.35}
              step={0.005}
              display={`${Math.round(t.size * project.height)}px`}
              onStart={() => beginGesture('Resize title')}
              onChange={(v) => updateTitle(t.id, { size: roundTime(v) }, true)}
              onEnd={endGesture}
            />

            {/* Text Color + Swatches */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Text Color</span>
                <div className="flex items-center gap-1.5">
                  <span className="font-mono-code text-slate-300">{t.color}</span>
                  <input
                    type="color"
                    value={t.color.startsWith('#') ? t.color : '#ffffff'}
                    onChange={(e) => updateTitle(t.id, { color: e.target.value }, false, 'Change text color')}
                    className="w-6 h-5 rounded border border-[#2a3242] bg-transparent cursor-pointer"
                  />
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {COLOR_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => updateTitle(t.id, { color: hex }, false, 'Change text color')}
                    className={`w-5 h-5 rounded-full border cursor-pointer ${
                      t.color.toLowerCase() === hex ? 'border-amber-400 scale-110' : 'border-[#333c4d]'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Position & 9-point placement */}
          <div className="space-y-2.5 pb-3 border-b border-[#202633]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-200">Position (or drag on preview)</span>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[
                { label: 'TL', x: 0.2, y: 0.16 },
                { label: 'TC', x: 0.5, y: 0.16 },
                { label: 'TR', x: 0.8, y: 0.16 },
                { label: 'ML', x: 0.2, y: 0.5 },
                { label: 'Center', x: 0.5, y: 0.5 },
                { label: 'MR', x: 0.8, y: 0.5 },
                { label: 'BL', x: 0.2, y: 0.84 },
                { label: 'BC', x: 0.5, y: 0.84 },
                { label: 'BR', x: 0.8, y: 0.84 },
              ].map((pos) => (
                <button
                  key={pos.label}
                  type="button"
                  onClick={() => updateTitle(t.id, { x: pos.x, y: pos.y }, false, 'Align title')}
                  className="py-1 rounded bg-[#1a1f2a] hover:bg-[#232b3a] text-[10px] text-slate-300 cursor-pointer"
                >
                  {pos.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <SliderRow
                label="X"
                value={t.x}
                min={0}
                max={1}
                step={0.01}
                display={`${Math.round(t.x * 100)}%`}
                onStart={() => beginGesture('Move title')}
                onChange={(v) => updateTitle(t.id, { x: roundTime(v) }, true)}
                onEnd={endGesture}
              />
              <SliderRow
                label="Y"
                value={t.y}
                min={0}
                max={1}
                step={0.01}
                display={`${Math.round(t.y * 100)}%`}
                onStart={() => beginGesture('Move title')}
                onChange={(v) => updateTitle(t.id, { y: roundTime(v) }, true)}
                onEnd={endGesture}
              />
            </div>
          </div>

          {/* Background Pill & Stroke */}
          <div className="space-y-3 pb-3 border-b border-[#202633]">
            <span className="text-xs font-medium text-slate-200">Background Pill & Outline</span>
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Pill Color</span>
              <input
                type="color"
                value={t.backgroundColor || '#09090b'}
                onChange={(e) =>
                  updateTitle(
                    t.id,
                    {
                      backgroundColor: e.target.value,
                      backgroundOpacity: (t.backgroundOpacity ?? 0) > 0 ? t.backgroundOpacity : 0.85,
                    },
                    false,
                    'Change pill color'
                  )
                }
                className="w-7 h-5 rounded border border-[#2a3242] bg-transparent cursor-pointer"
              />
            </div>
            <SliderRow
              label="Pill Opacity"
              value={t.backgroundOpacity ?? 0}
              min={0}
              max={1}
              step={0.02}
              display={`${Math.round((t.backgroundOpacity ?? 0) * 100)}%`}
              onStart={() => beginGesture('Adjust background opacity')}
              onChange={(v) =>
                updateTitle(
                  t.id,
                  { backgroundOpacity: roundTime(v), backgroundColor: t.backgroundColor || '#09090b' },
                  true
                )
              }
              onEnd={endGesture}
            />
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-slate-400">Stroke Color</span>
              <input
                type="color"
                value={t.strokeColor || '#000000'}
                onChange={(e) =>
                  updateTitle(t.id, { strokeColor: e.target.value }, false, 'Change stroke color')
                }
                className="w-7 h-5 rounded border border-[#2a3242] bg-transparent cursor-pointer"
              />
            </div>
            <SliderRow
              label="Stroke Width"
              value={t.strokeWidth ?? 0}
              min={0}
              max={0.2}
              step={0.005}
              display={`${Math.round((t.strokeWidth ?? 0) * 100)}%`}
              onStart={() => beginGesture('Adjust stroke width')}
              onChange={(v) =>
                updateTitle(
                  t.id,
                  { strokeWidth: roundTime(v), strokeColor: t.strokeColor || '#000000' },
                  true
                )
              }
              onEnd={endGesture}
            />
          </div>

          {/* Animation & Fades */}
          <div className="space-y-3">
            <span className="text-xs font-medium text-slate-200">Animation & Fades</span>
            <select
              value={t.animation ?? 'none'}
              onChange={(e) =>
                updateTitle(t.id, { animation: e.target.value as TitleAnimation }, false, 'Change title animation')
              }
              className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2.5 py-1.5 text-xs text-white outline-none"
            >
              {ANIMATIONS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </select>
            <SliderRow
              label="Fade In"
              value={t.fadeIn ?? 0}
              min={0}
              max={Math.min(3, dur)}
              step={0.05}
              display={`${(t.fadeIn ?? 0).toFixed(2)}s`}
              onStart={() => beginGesture('Adjust title fade in')}
              onChange={(v) => updateTitle(t.id, { fadeIn: roundTime(v) }, true)}
              onEnd={endGesture}
            />
            <SliderRow
              label="Fade Out"
              value={t.fadeOut ?? 0}
              min={0}
              max={Math.min(3, dur)}
              step={0.05}
              display={`${(t.fadeOut ?? 0).toFixed(2)}s`}
              onStart={() => beginGesture('Adjust title fade out')}
              onChange={(v) => updateTitle(t.id, { fadeOut: roundTime(v) }, true)}
              onEnd={endGesture}
            />
          </div>

          {/* Exact Timing */}
          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-[#202633]">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Start (s)</label>
              <input
                type="number"
                min={0}
                step={0.1}
                value={Number(t.start.toFixed(2))}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value));
                  if (Number.isFinite(val) && val < t.end - 0.05) {
                    updateTitle(t.id, { start: roundTime(val) }, false, 'Adjust title timing');
                  }
                }}
                className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2 py-1 text-xs font-mono-code text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">End (s)</label>
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={Number(t.end.toFixed(2))}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > t.start + 0.05) {
                    updateTitle(t.id, { end: roundTime(val) }, false, 'Adjust title timing');
                  }
                }}
                className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2 py-1 text-xs font-mono-code text-white"
              />
            </div>
          </div>
        </div>
      </aside>
    );
  }

  // =========================================================================
  // 4. PROJECT SETTINGS (Nothing selected)
  // =========================================================================
  const totalDur = getProjectDuration(project);
  return (
    <aside className="h-full bg-[#13161c] border-l border-[#232936] flex flex-col select-none min-w-0">
      <div className="px-3 py-2.5 border-b border-[#232936] bg-[#101319] flex items-center gap-2 shrink-0">
        <Sliders className="w-4 h-4 text-amber-400" />
        <span className="text-xs font-semibold text-white">Project Settings</span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        <div className="space-y-2">
          <span className="text-xs font-medium text-slate-300">Canvas Aspect & Resolution</span>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              { label: '16:9 1080p', w: 1920, h: 1080 },
              { label: '16:9 4K', w: 3840, h: 2160 },
              { label: '9:16 Shorts', w: 1080, h: 1920 },
              { label: '1:1 Square', w: 1080, h: 1080 },
              { label: '16:9 720p', w: 1280, h: 720 },
              { label: '4:5 Portrait', w: 1080, h: 1350 },
            ].map((p) => {
              const active = project.width === p.w && project.height === p.h;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => updateProjectMeta({ width: p.w, height: p.h })}
                  className={`px-2 py-1.5 rounded-md text-left border text-xs cursor-pointer transition-colors ${
                    active
                      ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                      : 'bg-[#171b24] border-[#252c38] text-slate-300 hover:border-[#364054]'
                  }`}
                >
                  <div className="font-medium">{p.label}</div>
                  <div className="text-[10px] font-mono-code text-slate-500">
                    {p.w}×{p.h}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-[#202633]">
          <span className="text-xs font-medium text-slate-300">Frame Rate</span>
          <div className="grid grid-cols-4 gap-1.5">
            {[24, 25, 30, 60].map((fps) => (
              <button
                key={fps}
                type="button"
                onClick={() => updateProjectMeta({ fps })}
                className={`py-1.5 rounded text-xs font-mono-code cursor-pointer ${
                  project.fps === fps
                    ? 'bg-amber-500 text-[#0c0e12] font-semibold'
                    : 'bg-[#171b24] text-slate-300 hover:bg-[#222836]'
                }`}
              >
                {fps}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-[#202633]">
          <span className="text-xs font-medium text-slate-300">Timeline Summary</span>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-[#0e1116] border border-[#222836] rounded-md p-2">
              <div className="text-[10px] text-slate-500">Total Duration</div>
              <div className="font-mono-code text-slate-200 mt-0.5">{totalDur.toFixed(2)}s</div>
            </div>
            <div className="bg-[#0e1116] border border-[#222836] rounded-md p-2">
              <div className="text-[10px] text-slate-500">Main Clips</div>
              <div className="font-mono-code text-slate-200 mt-0.5">{project.clips.length}</div>
            </div>
            <div className="bg-[#0e1116] border border-[#222836] rounded-md p-2">
              <div className="text-[10px] text-slate-500">Audio Clips</div>
              <div className="font-mono-code text-slate-200 mt-0.5">{project.audio.length}</div>
            </div>
            <div className="bg-[#0e1116] border border-[#222836] rounded-md p-2">
              <div className="text-[10px] text-slate-500">Titles</div>
              <div className="font-mono-code text-slate-200 mt-0.5">{project.titles.length}</div>
            </div>
          </div>
        </div>

        <div className="pt-2 border-t border-[#202633] text-[11px] text-slate-500 leading-relaxed">
          Select any video clip, overlay, audio track, or title on the timeline or preview monitor to adjust volume, fades, speed, color, transforms, and animations.
        </div>

        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="w-full py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0c0e12] text-xs font-semibold cursor-pointer transition-colors"
        >
          Open Export Studio
        </button>
      </div>
    </aside>
  );
};
