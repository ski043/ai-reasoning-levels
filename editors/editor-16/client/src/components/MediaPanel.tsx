import {
  Film,
  Flag,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Music,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useRef, useState } from 'react';
import {
  COLOR_PRESETS,
  formatShortDuration,
  formatTimecode,
  TRANSITION_OPTIONS,
} from '@shared/timelineMath';
import type { MediaItem, TitleItem, TransitionType } from '@shared/types';
import { getMediaThumbnailUrl } from '../api';
import { type SidebarTab, useEditorStore } from '../store/editorStore';

interface TitleTemplate {
  name: string;
  previewText: string;
  description: string;
  style: Partial<TitleItem>;
}

const TITLE_TEMPLATES: TitleTemplate[] = [
  {
    name: 'YouTube Hook',
    previewText: 'WAIT FOR IT',
    description: 'Bold punchy caption with outline',
    style: {
      text: 'WAIT FOR IT',
      x: 0.5,
      y: 0.5,
      size: 0.11,
      color: '#fde047',
      fontFamily: 'Oswald',
      fontWeight: 700,
      strokeColor: '#000000',
      strokeWidth: 0.1,
      shadow: true,
      animation: 'pop',
      animationDuration: 0.28,
    },
  },
  {
    name: 'Clean Lower Third',
    previewText: 'Alex Rivera\nCreative Director',
    description: 'Editorial pill callout bottom-left',
    style: {
      text: 'Alex Rivera\nCreative Director',
      x: 0.24,
      y: 0.84,
      size: 0.055,
      color: '#ffffff',
      fontFamily: 'Space Grotesk',
      fontWeight: 600,
      align: 'left',
      bgColor: 'rgba(12, 15, 22, 0.82)',
      bgPadding: 0.42,
      bgRadius: 0.28,
      shadow: false,
      animation: 'slideUp',
      animationDuration: 0.35,
    },
  },
  {
    name: 'Bold Subtitle',
    previewText: 'Here is how we built it',
    description: 'High-contrast bottom caption pill',
    style: {
      text: 'Here is how we built it',
      x: 0.5,
      y: 0.86,
      size: 0.065,
      color: '#ffffff',
      fontFamily: 'Inter',
      fontWeight: 800,
      bgColor: 'rgba(0, 0, 0, 0.72)',
      bgPadding: 0.32,
      bgRadius: 0.25,
      shadow: false,
      animation: 'fade',
      animationDuration: 0.2,
    },
  },
  {
    name: 'Cinematic Title',
    previewText: 'Chapter One',
    description: 'Elegant serif center title',
    style: {
      text: 'Chapter One',
      x: 0.5,
      y: 0.5,
      size: 0.105,
      color: '#f8fafc',
      fontFamily: 'Playfair Display',
      fontWeight: 700,
      shadow: true,
      animation: 'fade',
      animationDuration: 0.6,
    },
  },
  {
    name: 'Terminal Typewriter',
    previewText: '$ npm run deploy',
    description: 'Monospace typing reveal',
    style: {
      text: '$ npm run deploy',
      x: 0.5,
      y: 0.78,
      size: 0.06,
      color: '#34d399',
      fontFamily: 'JetBrains Mono',
      fontWeight: 600,
      bgColor: 'rgba(10, 14, 20, 0.88)',
      bgPadding: 0.36,
      bgRadius: 0.2,
      animation: 'typewriter',
      animationDuration: 0.5,
    },
  },
  {
    name: 'Highlight Badge',
    previewText: 'Step 01 — Setup',
    description: 'Amber accent banner',
    style: {
      text: 'Step 01 — Setup',
      x: 0.5,
      y: 0.18,
      size: 0.06,
      color: '#0b0d11',
      fontFamily: 'Space Grotesk',
      fontWeight: 700,
      bgColor: '#f59e0b',
      bgPadding: 0.34,
      bgRadius: 0.3,
      animation: 'slideUp',
      animationDuration: 0.3,
    },
  },
];

export function MediaPanel() {
  const sidebarTab = useEditorStore((s) => s.sidebarTab);
  const setSidebarTab = useEditorStore((s) => s.setSidebarTab);
  const media = useEditorStore((s) => s.media);
  const uploads = useEditorStore((s) => s.uploads);
  const project = useEditorStore((s) => s.project);
  const selection = useEditorStore((s) => s.selection);
  const uploadFiles = useEditorStore((s) => s.uploadFiles);
  const removeMedia = useEditorStore((s) => s.removeMedia);
  const addClipFromMedia = useEditorStore((s) => s.addClipFromMedia);
  const addAudioFromMedia = useEditorStore((s) => s.addAudioFromMedia);
  const addOverlayFromMedia = useEditorStore((s) => s.addOverlayFromMedia);
  const addTitle = useEditorStore((s) => s.addTitle);
  const updateClip = useEditorStore((s) => s.updateClip);
  const updateAudioClip = useEditorStore((s) => s.updateAudioClip);
  const addMarker = useEditorStore((s) => s.addMarker);
  const deleteMarker = useEditorStore((s) => s.deleteMarker);
  const setCurrentTime = useEditorStore((s) => s.setCurrentTime);
  const notify = useEditorStore((s) => s.notify);

  const [filterType, setFilterType] = useState<'all' | 'video' | 'audio' | 'image'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredMedia = media.filter((m) => {
    if (filterType !== 'all' && m.type !== filterType) return false;
    if (searchQuery.trim() && !m.name.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const selectedClip =
    selection?.kind === 'clip' ? project?.clips.find((c) => c.id === selection.id) : null;
  const selectedAudio =
    selection?.kind === 'audio' ? project?.audio.find((a) => a.id === selection.id) : null;

  const handleFilesDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      void uploadFiles(e.dataTransfer.files);
    }
  };

  const applyColorPreset = (presetFilters: (typeof COLOR_PRESETS)[number]['filters']) => {
    if (!selectedClip) {
      notify('Select a video or image clip on the timeline first', 'info');
      return;
    }
    updateClip(selectedClip.id, { filters: { ...presetFilters } });
  };

  const applyTransition = (type: TransitionType) => {
    if (!selectedClip) {
      notify('Select a clip on the main video track to apply a transition', 'info');
      return;
    }
    updateClip(selectedClip.id, {
      transitionIn: type === 'none' ? undefined : { type, duration: 0.5 },
    });
  };

  const tabs: Array<{ id: SidebarTab; label: string; icon: typeof Film }> = [
    { id: 'media', label: 'Media', icon: FolderOpen },
    { id: 'titles', label: 'Titles', icon: Type },
    { id: 'effects', label: 'Look', icon: Sparkles },
    { id: 'audio', label: 'Audio', icon: Music },
  ];

  return (
    <aside className="w-[300px] shrink-0 bg-[#12151c] border-r border-[#222633] flex flex-col overflow-hidden">
      {/* Vertical/Top Tab Bar */}
      <div className="grid grid-cols-4 border-b border-[#222633] bg-[#0f1218]">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = sidebarTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSidebarTab(tab.id)}
              className={`py-2.5 flex flex-col items-center gap-1 text-[11px] font-medium transition-colors border-b-2 cursor-pointer ${
                active
                  ? 'text-amber-400 border-amber-400 bg-[#161a23]'
                  : 'text-slate-400 border-transparent hover:text-slate-200 hover:bg-[#141820]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* MEDIA BIN */}
      {sidebarTab === 'media' && (
        <div
          className={`flex-1 flex flex-col min-h-0 ${dragOver ? 'ring-2 ring-inset ring-amber-400 bg-amber-500/5' : ''}`}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={handleFilesDrop}
        >
          <div className="p-2.5 space-y-2 border-b border-[#1f2430]">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 h-8 rounded-md bg-[#1e2330] hover:bg-[#272e3f] border border-[#30384c] text-xs font-medium text-slate-100 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-amber-400" />
                <span>Import media</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,audio/*,image/*"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    void uploadFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search clips..."
                className="w-full h-7 pl-8 pr-2.5 rounded bg-[#0e1016] border border-[#242938] text-xs text-slate-200 placeholder:text-slate-500 outline-none focus:border-amber-500/60"
              />
            </div>

            <div className="flex gap-1">
              {(['all', 'video', 'audio', 'image'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setFilterType(t)}
                  className={`flex-1 py-1 rounded text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                    filterType === t
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35'
                      : 'bg-[#171b24] text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Active Uploads */}
          {uploads.length > 0 && (
            <div className="px-2.5 py-2 border-b border-[#1f2430] space-y-1.5 bg-[#10131b]">
              {uploads.map((u) => (
                <div key={u.tempId} className="text-xs">
                  <div className="flex justify-between text-slate-300 mb-1">
                    <span className="truncate pr-2">{u.name}</span>
                    <span className="tabular-nums text-amber-400">{Math.round(u.progress * 100)}%</span>
                  </div>
                  <div className="h-1 bg-[#232836] rounded overflow-hidden">
                    <div
                      className="h-full bg-amber-400 transition-all duration-150"
                      style={{ width: `${Math.round(u.progress * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Media Grid */}
          <div className="flex-1 overflow-y-auto p-2.5">
            {filteredMedia.length === 0 ? (
              <div
                onClick={() => fileInputRef.current?.click()}
                className="h-44 rounded-lg border border-dashed border-[#2b3142] hover:border-amber-500/50 bg-[#0f1218] flex flex-col items-center justify-center text-center p-4 cursor-pointer transition-colors"
              >
                <Upload className="w-6 h-6 text-slate-500 mb-2" />
                <div className="text-xs font-medium text-slate-300">
                  {media.length === 0 ? 'Drop video, audio, or images here' : 'No matching media'}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  MP4, MOV, WebM, MP3, WAV, PNG, JPG up to 2 GB
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {filteredMedia.map((item) => (
                  <MediaCard
                    key={item.id}
                    item={item}
                    onAddMain={() => addClipFromMedia(item.id)}
                    onAddAudio={() => addAudioFromMedia(item.id)}
                    onAddOverlay={() => addOverlayFromMedia(item.id)}
                    onDelete={() => void removeMedia(item.id)}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TITLES TAB */}
      {sidebarTab === 'titles' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
          <div className="flex items-center justify-between px-1 pb-1">
            <span className="text-xs text-slate-400">Click to place at playhead</span>
            <button
              type="button"
              onClick={() => addTitle()}
              className="text-xs text-amber-400 hover:text-amber-300 font-medium flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Blank title
            </button>
          </div>
          {TITLE_TEMPLATES.map((tpl) => (
            <button
              key={tpl.name}
              type="button"
              onClick={() => addTitle(tpl.style)}
              className="w-full text-left rounded-lg bg-[#171b24] hover:bg-[#1e2330] border border-[#252b3b] hover:border-amber-500/40 p-2.5 transition-all cursor-pointer group"
            >
              <div className="h-14 rounded bg-[#0c0e14] border border-[#202533] mb-2 flex items-center justify-center px-2 overflow-hidden">
                <span
                  className="truncate max-w-full px-2 py-0.5 rounded"
                  style={{
                    fontFamily: tpl.style.fontFamily || 'Inter',
                    fontWeight: tpl.style.fontWeight ?? 700,
                    color: tpl.style.color ?? '#ffffff',
                    backgroundColor: tpl.style.bgColor ?? 'transparent',
                    fontSize: '14px',
                  }}
                >
                  {tpl.previewText.split('\n')[0]}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-slate-200 group-hover:text-amber-300">
                    {tpl.name}
                  </div>
                  <div className="text-[11px] text-slate-500">{tpl.description}</div>
                </div>
                <Plus className="w-4 h-4 text-slate-500 group-hover:text-amber-400 shrink-0" />
              </div>
            </button>
          ))}
        </div>
      )}

      {/* LOOK / EFFECTS & TRANSITIONS TAB */}
      {sidebarTab === 'effects' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">Color presets</div>
            <div className="grid grid-cols-2 gap-1.5">
              {COLOR_PRESETS.map((preset) => {
                const active = selectedClip?.filters?.preset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyColorPreset(preset.filters)}
                    className={`rounded-md p-2 text-left border transition-all cursor-pointer ${
                      active
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : 'bg-[#171b24] hover:bg-[#1e2330] border-[#252b3b] text-slate-300'
                    }`}
                  >
                    <div
                      className="h-5 rounded mb-1.5"
                      style={{
                        background: `linear-gradient(135deg, ${preset.swatch[0]}, ${preset.swatch[1]})`,
                      }}
                    />
                    <div className="text-[11px] font-medium truncate">{preset.name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-[#202534] pt-3">
            <div className="text-xs font-medium text-slate-300 mb-2">Clip transitions (incoming)</div>
            <div className="space-y-1.5">
              {TRANSITION_OPTIONS.map((tr) => {
                const active = (selectedClip?.transitionIn?.type ?? 'none') === tr.type;
                return (
                  <button
                    key={tr.type}
                    type="button"
                    onClick={() => applyTransition(tr.type)}
                    className={`w-full px-2.5 py-2 rounded-md text-left border transition-colors cursor-pointer flex items-center justify-between ${
                      active
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : 'bg-[#171b24] hover:bg-[#1e2330] border-[#252b3b] text-slate-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-medium">{tr.label}</div>
                      <div className="text-[11px] text-slate-500">{tr.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* AUDIO & MARKERS TAB */}
      {sidebarTab === 'audio' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-4">
          <div>
            <div className="text-xs font-medium text-slate-300 mb-2">Quick audio presets</div>
            <p className="text-[11px] text-slate-500 mb-2">
              Applies to the currently selected video or audio clip.
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {[
                { label: 'Dialogue (100%)', vol: 1.0, fi: 0.05, fo: 0.05 },
                { label: 'Boost Voice (150%)', vol: 1.5, fi: 0.05, fo: 0.05 },
                { label: 'BG Music (22%)', vol: 0.22, fi: 1.0, fo: 1.5 },
                { label: 'Soft Bed (12%)', vol: 0.12, fi: 1.5, fo: 2.0 },
                { label: 'Smooth Fade In/Out', vol: null, fi: 0.75, fo: 0.75 },
                { label: 'Mute Clip', vol: 0, fi: 0, fo: 0 },
              ].map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    if (selectedClip) {
                      updateClip(selectedClip.id, {
                        ...(p.vol !== null ? { volume: p.vol, muted: p.vol === 0 } : {}),
                        fadeIn: p.fi,
                        fadeOut: p.fo,
                      });
                    } else if (selectedAudio) {
                      updateAudioClip(selectedAudio.id, {
                        ...(p.vol !== null ? { volume: p.vol, muted: p.vol === 0 } : {}),
                        fadeIn: p.fi,
                        fadeOut: p.fo,
                      });
                    } else {
                      notify('Select a video or audio clip first', 'info');
                    }
                  }}
                  className="px-2.5 py-2 rounded-md bg-[#171b24] hover:bg-[#1f2533] border border-[#252b3b] text-xs text-slate-200 text-left cursor-pointer"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="border-t border-[#202534] pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-slate-300">Timeline markers</span>
              <button
                type="button"
                onClick={() => addMarker()}
                className="text-xs text-amber-400 hover:text-amber-300 flex items-center gap-1 cursor-pointer"
              >
                <Flag className="w-3 h-3" />
                Add (M)
              </button>
            </div>
            {(!project?.markers || project.markers.length === 0) ? (
              <div className="text-[11px] text-slate-500 py-3 text-center bg-[#0f1218] rounded border border-[#1f2430]">
                Press M while playing or scrubbing to mark beats or chapters.
              </div>
            ) : (
              <div className="space-y-1.5">
                {project.markers.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => setCurrentTime(m.time)}
                    className="px-2.5 py-1.5 rounded bg-[#171b24] hover:bg-[#1f2432] border border-[#252b3b] flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: m.color }}
                      />
                      <span className="text-xs text-slate-200 truncate">{m.label}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11px] text-slate-400 tabular-nums font-mono-code">
                        {formatTimecode(m.time, project.fps)}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteMarker(m.id);
                        }}
                        className="text-slate-500 hover:text-rose-400 p-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </aside>
  );
}

function MediaCard({
  item,
  onAddMain,
  onAddAudio,
  onAddOverlay,
  onDelete,
}: {
  item: MediaItem;
  onAddMain: () => void;
  onAddAudio: () => void;
  onAddOverlay: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData('application/x-cutline-media', JSON.stringify(item));
        e.dataTransfer.effectAllowed = 'copy';
      }}
      onDoubleClick={onAddMain}
      className="group rounded-lg bg-[#171b24] border border-[#252b3b] hover:border-amber-500/50 overflow-hidden flex flex-col transition-all cursor-grab active:cursor-grabbing"
      title={`${item.name} — Drag to timeline or double-click to add`}
    >
      <div className="relative aspect-video bg-[#0c0e14] flex items-center justify-center overflow-hidden">
        {item.type === 'audio' ? (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-emerald-950/60 to-[#0e1218] text-emerald-400">
            <Music className="w-6 h-6" />
          </div>
        ) : (
          <img
            src={getMediaThumbnailUrl(item.id)}
            alt={item.name}
            loading="lazy"
            className="w-full h-full object-cover"
          />
        )}

        {/* Type & duration badges */}
        <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-slate-200 flex items-center gap-1 backdrop-blur-xs">
          {item.type === 'video' && <Film className="w-2.5 h-2.5 text-sky-400" />}
          {item.type === 'image' && <ImageIcon className="w-2.5 h-2.5 text-violet-400" />}
          {item.type === 'audio' && <Music className="w-2.5 h-2.5 text-emerald-400" />}
          {item.type === 'video' &&
            (item.hasAudio ? (
              <Volume2 className="w-2.5 h-2.5 text-emerald-400" />
            ) : (
              <VolumeX className="w-2.5 h-2.5 text-slate-500" />
            ))}
        </div>

        {item.duration !== null && (
          <div className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] text-slate-100 tabular-nums font-mono-code">
            {formatShortDuration(item.duration)}
          </div>
        )}

        {/* Hover quick actions */}
        <div className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAddMain();
            }}
            className="p-1.5 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer"
            title={item.type === 'audio' ? 'Add to audio track' : 'Add to main timeline'}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          {item.type !== 'audio' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddOverlay();
              }}
              className="p-1.5 rounded-md bg-cyan-500/90 hover:bg-cyan-400 text-slate-950 cursor-pointer"
              title="Add as B-roll / Picture-in-Picture overlay"
            >
              <Layers className="w-3.5 h-3.5" />
            </button>
          )}
          {item.type === 'video' && item.hasAudio && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAddAudio();
              }}
              className="p-1.5 rounded-md bg-emerald-500/90 hover:bg-emerald-400 text-slate-950 cursor-pointer"
              title="Add sound only to audio track"
            >
              <Music className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete();
            }}
            className="p-1.5 rounded-md bg-[#1f2431]/90 hover:bg-rose-500 text-slate-200 hover:text-white cursor-pointer"
            title="Delete media"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="px-2 py-1.5">
        <div className="text-[11px] font-medium text-slate-200 truncate">{item.name}</div>
        <div className="text-[10px] text-slate-500 tabular-nums">
          {item.width && item.height ? `${item.width}×${item.height}` : 'Audio'}
        </div>
      </div>
    </div>
  );
}
