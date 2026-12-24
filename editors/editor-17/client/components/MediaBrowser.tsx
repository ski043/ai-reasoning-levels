import React, { useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Film,
  Image as ImageIcon,
  Layers,
  Loader2,
  Music,
  Palette,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { COLOR_PRESETS } from '../../shared/colorPresets.ts';
import { formatChapterTime, formatShortDuration } from '../../shared/time.ts';
import { TITLE_PRESETS } from '../../shared/titlePresets.ts';
import type { MediaItem, TransitionType } from '../../shared/types.ts';
import { getMediaFilmstripUrl, getMediaThumbnailUrl } from '../api.ts';
import { type LeftTab, useEditorStore } from '../store/editorStore.ts';
import { playbackClock } from '../store/playbackClock.ts';

const TRANSITIONS: Array<{ type: TransitionType; name: string; desc: string }> = [
  { type: 'crossfade', name: 'Crossfade', desc: 'Smooth opacity dissolve' },
  { type: 'fadeblack', name: 'Dip to Black', desc: 'Fade out and back in' },
  { type: 'wipeleft', name: 'Wipe Left', desc: 'Reveal right-to-left' },
  { type: 'wiperight', name: 'Wipe Right', desc: 'Reveal left-to-right' },
  { type: 'wipeup', name: 'Wipe Up', desc: 'Reveal bottom-to-top' },
  { type: 'wipedown', name: 'Wipe Down', desc: 'Reveal top-to-bottom' },
  { type: 'slideleft', name: 'Slide Left', desc: 'Push incoming from right' },
  { type: 'slideright', name: 'Slide Right', desc: 'Push incoming from left' },
];

const MediaCard: React.FC<{ item: MediaItem }> = ({ item }) => {
  const filmstripMeta = useEditorStore((s) => s.filmstrips[item.id]);
  const addMediaToTimeline = useEditorStore((s) => s.addMediaToTimeline);
  const deleteMediaItem = useEditorStore((s) => s.deleteMediaItem);
  const ensureFilmstrip = useEditorStore((s) => s.ensureFilmstrip);

  const [hoverFrac, setHoverFrac] = useState<number | null>(null);

  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData(
      'application/x-cutline-item',
      JSON.stringify({ kind: 'media', mediaId: item.id, mediaType: item.type })
    );
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (item.type !== 'video') return;
    if (!filmstripMeta) ensureFilmstrip(item.id);
    const rect = e.currentTarget.getBoundingClientRect();
    const frac = Math.max(0, Math.min(0.999, (e.clientX - rect.left) / Math.max(1, rect.width)));
    setHoverFrac(frac);
  };

  const frameIdx =
    hoverFrac !== null && filmstripMeta
      ? Math.min(filmstripMeta.count - 1, Math.floor(hoverFrac * filmstripMeta.count))
      : 0;

  return (
    <div
      draggable
      onDragStart={handleDragStart}
      className="group relative bg-[#161a23] hover:bg-[#1c222e] border border-[#242b38] hover:border-[#374257] rounded-lg overflow-hidden transition-colors cursor-grab active:cursor-grabbing"
    >
      {/* Visual Thumbnail / Hover Scrub Preview */}
      <div
        className="relative aspect-video bg-[#0b0d11] overflow-hidden flex items-center justify-center"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHoverFrac(null)}
        onDoubleClick={() =>
          addMediaToTimeline(item.id, item.type === 'audio' ? 'audio' : 'v1')
        }
      >
        {item.type === 'audio' ? (
          <div className="flex flex-col items-center gap-1.5 text-emerald-400/80">
            <Music className="w-7 h-7" />
            <span className="text-[11px] text-slate-400">Audio</span>
          </div>
        ) : hoverFrac !== null && filmstripMeta && item.type === 'video' ? (
          <div
            className="w-full h-full bg-no-repeat"
            style={{
              backgroundImage: `url(${getMediaFilmstripUrl(item.id)})`,
              backgroundSize: `${filmstripMeta.count * 100}% 100%`,
              backgroundPosition: `${filmstripMeta.count > 1 ? (frameIdx / (filmstripMeta.count - 1)) * 100 : 0}% 0%`,
            }}
          />
        ) : (
          <img
            src={getMediaThumbnailUrl(item.id)}
            alt={item.name}
            loading="lazy"
            className="w-full h-full object-contain bg-black"
          />
        )}

        {/* Hover scrub bar */}
        {hoverFrac !== null && item.type === 'video' && (
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-amber-400 pointer-events-none shadow"
            style={{ left: `${hoverFrac * 100}%` }}
          />
        )}

        {/* Duration badge */}
        <div className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono-code text-slate-200 flex items-center gap-1">
          {item.type === 'video' &&
            (item.hasAudio ? (
              <Volume2 className="w-2.5 h-2.5 text-emerald-400" />
            ) : (
              <VolumeX className="w-2.5 h-2.5 text-slate-500" />
            ))}
          <span>{formatShortDuration(item.duration)}</span>
        </div>

        {/* Type icon badge */}
        <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-slate-300 flex items-center gap-1">
          {item.type === 'video' && <Film className="w-2.5 h-2.5 text-blue-400" />}
          {item.type === 'image' && <ImageIcon className="w-2.5 h-2.5 text-violet-400" />}
          {item.type === 'audio' && <Music className="w-2.5 h-2.5 text-emerald-400" />}
          {item.width && item.height && (
            <span className="font-mono-code text-[9px] text-slate-400">
              {item.width}×{item.height}
            </span>
          )}
        </div>

        {/* Quick hover actions */}
        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              addMediaToTimeline(item.id, item.type === 'audio' ? 'audio' : 'v1');
            }}
            className="flex items-center gap-1 px-2 py-1 rounded bg-amber-500 hover:bg-amber-400 text-[#0c0e12] text-[11px] font-semibold shadow cursor-pointer"
            title="Add to timeline"
          >
            <Plus className="w-3 h-3 stroke-[2.5]" />
            Add
          </button>
          {item.type !== 'audio' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                addMediaToTimeline(item.id, 'v2');
              }}
              className="flex items-center gap-1 px-2 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-medium shadow cursor-pointer"
              title="Add as Picture-in-Picture / Overlay (V2)"
            >
              <Layers className="w-3 h-3" />
              PIP
            </button>
          )}
        </div>
      </div>

      {/* Footer name + delete */}
      <div className="px-2 py-1.5 flex items-center justify-between gap-1">
        <span className="text-[11px] text-slate-200 truncate" title={item.name}>
          {item.name}
        </span>
        <button
          type="button"
          onClick={() => void deleteMediaItem(item.id)}
          className="opacity-0 group-hover:opacity-100 p-1 rounded text-slate-500 hover:text-red-400 hover:bg-red-500/15 transition-all shrink-0 cursor-pointer"
          title="Delete media file"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

export const MediaBrowser: React.FC = () => {
  const leftTab = useEditorStore((s) => s.leftTab);
  const setLeftTab = useEditorStore((s) => s.setLeftTab);
  const media = useEditorStore((s) => s.media);
  const uploads = useEditorStore((s) => s.uploads);
  const project = useEditorStore((s) => s.project);
  const selection = useEditorStore((s) => s.selection);

  const uploadFiles = useEditorStore((s) => s.uploadFiles);
  const addTitleFromPreset = useEditorStore((s) => s.addTitleFromPreset);
  const applyTransitionToClip = useEditorStore((s) => s.applyTransitionToClip);
  const applyColorPresetToSelected = useEditorStore((s) => s.applyColorPresetToSelected);
  const addMarker = useEditorStore((s) => s.addMarker);
  const updateMarker = useEditorStore((s) => s.updateMarker);
  const deleteMarker = useEditorStore((s) => s.deleteMarker);
  const addToast = useEditorStore((s) => s.addToast);

  const [search, setSearch] = useState('');
  const [mediaFilter, setMediaFilter] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [dragHover, setDragHover] = useState(false);
  const [copiedChapters, setCopiedChapters] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredMedia = media.filter((m) => {
    if (mediaFilter !== 'all' && m.type !== mediaFilter) return false;
    if (search.trim() && !m.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  const tabs: Array<{ id: LeftTab; label: string; icon: React.ReactNode }> = [
    { id: 'media', label: 'Media', icon: <Film className="w-3.5 h-3.5" /> },
    { id: 'titles', label: 'Titles', icon: <Type className="w-3.5 h-3.5" /> },
    { id: 'transitions', label: 'Trans', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'color', label: 'Looks', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'chapters', label: 'Chapters', icon: <Bookmark className="w-3.5 h-3.5" /> },
  ];

  const handleDropFiles = (e: React.DragEvent) => {
    e.preventDefault();
    setDragHover(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void uploadFiles(e.dataTransfer.files);
    }
  };

  const handleApplyTransition = (type: TransitionType) => {
    if (selection?.kind === 'clip') {
      applyTransitionToClip(selection.id, { type, duration: 0.6 });
      addToast('success', `Applied ${type} transition`);
    } else {
      addToast('info', 'Select a video clip on V1 or drag transition onto a cut');
    }
  };

  const copyYouTubeChapters = () => {
    const markers = project?.markers ?? [];
    if (markers.length === 0) return;
    const text = markers.map((m) => `${formatChapterTime(m.time)} ${m.label}`).join('\n');
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedChapters(true);
        addToast('success', 'Copied YouTube chapters to clipboard');
        setTimeout(() => setCopiedChapters(false), 1800);
      })
      .catch(() => addToast('error', 'Could not access clipboard'));
  };

  return (
    <aside className="h-full bg-[#13161c] border-r border-[#232936] flex flex-col select-none min-w-0">
      {/* Tab Bar */}
      <div className="flex items-center border-b border-[#232936] px-1 pt-1 gap-0.5 shrink-0 bg-[#101319]">
        {tabs.map((tab) => {
          const active = leftTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setLeftTab(tab.id)}
              className={`flex-1 flex flex-col items-center gap-0.5 py-1.5 px-1 rounded-t-md text-[11px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#13161c] text-amber-400 border-t border-x border-[#232936]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* MEDIA TAB */}
      {leftTab === 'media' && (
        <div
          className="flex-1 flex flex-col min-h-0"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDragHover(true);
            }
          }}
          onDragLeave={() => setDragHover(false)}
          onDrop={handleDropFiles}
        >
          {/* Import button + Search */}
          <div className="p-2.5 space-y-2 border-b border-[#1e2430] shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="video/*,audio/*,image/*,.mkv,.mov,.avi,.webm,.mp4,.mp3,.wav,.m4a,.flac,.ogg,.png,.jpg,.jpeg,.webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void uploadFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg border border-dashed text-xs font-medium transition-colors cursor-pointer ${
                dragHover
                  ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                  : 'bg-[#181d27] hover:bg-[#1f2634] border-[#313b4f] text-slate-200'
              }`}
            >
              <Upload className="w-3.5 h-3.5 text-amber-400" />
              <span>{dragHover ? 'Drop files to import' : 'Import Media or Drag Files'}</span>
            </button>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter media..."
                  className="w-full bg-[#0e1116] border border-[#252c38] focus:border-amber-500/60 rounded-md pl-7 pr-2 py-1 text-xs text-slate-200 placeholder-slate-500 outline-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-1">
              {(['all', 'video', 'audio', 'image'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setMediaFilter(f)}
                  className={`flex-1 py-1 rounded text-[11px] capitalize transition-colors cursor-pointer ${
                    mediaFilter === f
                      ? 'bg-[#252d3c] text-white font-medium'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-[#1a1f2a]'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Active Uploads */}
          {uploads.length > 0 && (
            <div className="px-2.5 py-2 border-b border-[#1e2430] space-y-1.5 bg-[#101319] shrink-0">
              {uploads.map((u) => (
                <div key={u.id} className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="truncate text-slate-300 pr-2">{u.name}</span>
                    <span className="font-mono-code text-amber-400 shrink-0 flex items-center gap-1">
                      {u.status === 'processing' && <Loader2 className="w-3 h-3 animate-spin" />}
                      {u.status === 'error'
                        ? 'Failed'
                        : u.status === 'processing'
                          ? 'Probing'
                          : `${Math.round(u.progress * 100)}%`}
                    </span>
                  </div>
                  <div className="h-1 w-full bg-[#1f2634] rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all ${u.status === 'error' ? 'bg-red-500' : 'bg-amber-500'}`}
                      style={{ width: `${Math.max(5, u.progress * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Media Grid */}
          <div className="flex-1 overflow-y-auto p-2.5">
            {filteredMedia.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 py-8 text-slate-500 space-y-2">
                <Film className="w-8 h-8 opacity-30" />
                <div className="text-xs font-medium text-slate-400">
                  {media.length === 0 ? 'Your media bin is empty' : 'No matching files'}
                </div>
                <p className="text-[11px] leading-relaxed">
                  Drop videos, music, voiceovers, or images anywhere in the window to import.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {filteredMedia.map((item) => (
                  <MediaCard key={item.id} item={item} />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TITLES TAB */}
      {leftTab === 'titles' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          <div className="text-[11px] text-slate-400 px-0.5">
            Click to insert at playhead or drag directly onto the timeline. Double-click any title on the video preview to edit inline.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {TITLE_PRESETS.map((preset) => (
              <div
                key={preset.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    'application/x-cutline-item',
                    JSON.stringify({ kind: 'title-preset', presetId: preset.id })
                  );
                }}
                onClick={() => addTitleFromPreset(preset.id)}
                className="group rounded-lg border border-[#252c38] hover:border-amber-500/60 overflow-hidden cursor-pointer transition-all bg-[#161a23]"
              >
                <div
                  className="h-16 flex items-center justify-center p-2 overflow-hidden relative"
                  style={{ background: preset.previewBg }}
                >
                  <span
                    className="truncate max-w-full px-1.5 py-0.5 text-center leading-tight"
                    style={{
                      fontFamily: `"${preset.defaults.fontFamily ?? 'Inter'}", sans-serif`,
                      fontWeight: preset.defaults.fontWeight ?? '700',
                      fontStyle: preset.defaults.fontStyle ?? 'normal',
                      color: preset.defaults.color,
                      fontSize: '13px',
                      backgroundColor:
                        (preset.defaults.backgroundOpacity ?? 0) > 0 && preset.defaults.backgroundColor
                          ? preset.defaults.backgroundColor
                          : 'transparent',
                      borderRadius: '4px',
                      WebkitTextStroke:
                        (preset.defaults.strokeWidth ?? 0) > 0
                          ? `0.6px ${preset.defaults.strokeColor ?? '#000'}`
                          : undefined,
                    }}
                  >
                    {preset.defaults.text.split('\n')[0]}
                  </span>
                  <span className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 bg-amber-500 text-[#0c0e12] rounded p-0.5 transition-opacity">
                    <Plus className="w-3 h-3 stroke-[2.5]" />
                  </span>
                </div>
                <div className="px-2 py-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-medium text-slate-200 truncate">{preset.name}</span>
                  <span className="text-[10px] text-slate-500">{preset.defaults.animation}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TRANSITIONS TAB */}
      {leftTab === 'transitions' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          <div className="text-[11px] text-slate-400 px-0.5">
            Drag onto any cut between two V1 clips, or select the second clip and click to apply.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {TRANSITIONS.map((tr) => (
              <div
                key={tr.type}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(
                    'application/x-cutline-item',
                    JSON.stringify({ kind: 'transition', transitionType: tr.type })
                  );
                }}
                onClick={() => handleApplyTransition(tr.type)}
                className="p-2.5 rounded-lg bg-[#161a23] hover:bg-[#1e2432] border border-[#252c38] hover:border-amber-500/60 cursor-pointer transition-colors space-y-1"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-100">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="truncate">{tr.name}</span>
                </div>
                <div className="text-[11px] text-slate-400 leading-snug">{tr.desc}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* COLOR LOOKS TAB */}
      {leftTab === 'color' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          <div className="text-[11px] text-slate-400 px-0.5">
            Select any video or image clip on the timeline and click a look to grade it instantly.
          </div>
          <div className="grid grid-cols-2 gap-2">
            {COLOR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyColorPresetToSelected(preset.id)}
                className="text-left rounded-lg overflow-hidden border border-[#252c38] hover:border-amber-500/60 bg-[#161a23] hover:bg-[#1d2330] transition-colors cursor-pointer"
              >
                <div
                  className="h-12 w-full"
                  style={{
                    background: `linear-gradient(135deg, ${preset.swatch[0]} 0%, ${preset.swatch[1]} 100%)`,
                  }}
                />
                <div className="px-2 py-1.5 text-xs font-medium text-slate-200">{preset.name}</div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* CHAPTERS / MARKERS TAB */}
      {leftTab === 'chapters' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-[#1e2430] flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => addMarker(playbackClock.getTime())}
              className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md bg-amber-500 hover:bg-amber-400 text-[#0c0e12] text-xs font-semibold cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5" />
              Add Marker (M)
            </button>
            <button
              type="button"
              disabled={(project?.markers?.length ?? 0) === 0}
              onClick={copyYouTubeChapters}
              className="flex items-center gap-1 py-1.5 px-2.5 rounded-md bg-[#1c222e] hover:bg-[#252d3c] disabled:opacity-40 text-xs text-slate-200 border border-[#2a3345] cursor-pointer"
              title="Copy formatted YouTube chapter timestamps"
            >
              {copiedChapters ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>Copy</span>
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            {(project?.markers?.length ?? 0) === 0 ? (
              <div className="text-center py-8 text-xs text-slate-500 space-y-1">
                <Bookmark className="w-6 h-6 mx-auto opacity-30" />
                <div>No chapter markers yet.</div>
                <div className="text-[11px]">Press M anywhere on the timeline to add one.</div>
              </div>
            ) : (
              project!.markers!.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-2 p-2 rounded-lg bg-[#161a23] border border-[#252c38] hover:border-[#374257]"
                >
                  <button
                    type="button"
                    onClick={() => playbackClock.seek(m.time)}
                    className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 font-mono-code text-[11px] hover:bg-amber-500/25 shrink-0 cursor-pointer"
                  >
                    {formatChapterTime(m.time)}
                  </button>
                  <input
                    value={m.label}
                    onChange={(e) => updateMarker(m.id, { label: e.target.value })}
                    className="flex-1 min-w-0 bg-transparent text-xs text-slate-200 outline-none focus:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => deleteMarker(m.id)}
                    className="p-1 text-slate-500 hover:text-red-400 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
