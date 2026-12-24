import React, { useRef, useState } from 'react';
import { Film, Image as ImageIcon, Music, Plus, Trash2, Upload, Volume2 } from 'lucide-react';
import type { MediaItem, MediaType } from '../../../shared/types.js';
import { formatDurationShort } from '../utils/time.js';

interface UploadProgress {
  id: string;
  name: string;
  progress: number;
}

interface MediaBinProps {
  media: MediaItem[];
  uploads: UploadProgress[];
  onUploadFiles: (files: FileList | File[]) => void;
  onAddToTimeline: (item: MediaItem) => void;
  onDeleteMedia: (item: MediaItem) => void;
}

export function MediaBin({
  media,
  uploads,
  onUploadFiles,
  onAddToTimeline,
  onDeleteMedia,
}: MediaBinProps) {
  const [filter, setFilter] = useState<'all' | MediaType>('all');
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = filter === 'all' ? media : media.filter((m) => m.type === filter);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className={`flex flex-col h-full bg-[#12151b] border-r border-[#222731] select-none transition-colors ${
        dragOver ? 'ring-2 ring-inset ring-cyan-400 bg-cyan-950/20' : ''
      }`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-[#222731]">
        <span className="text-sm font-medium text-zinc-200">Media</span>
        <button
          onClick={() => fileInputRef.current?.click()}
          className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/30 transition-colors cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/*,audio/*,image/*"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onUploadFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
      </div>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 px-2.5 py-2 border-b border-[#222731] text-xs">
        {(['all', 'video', 'audio', 'image'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setFilter(tab)}
            className={`px-2 py-1 rounded capitalize transition-colors cursor-pointer ${
              filter === tab
                ? 'bg-[#232936] text-white font-medium'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-[#1a1f28]'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* Active uploads */}
      {uploads.length > 0 && (
        <div className="px-2.5 py-2 space-y-1.5 border-b border-[#222731] bg-[#0f1217]">
          {uploads.map((u) => (
            <div key={u.id} className="text-xs">
              <div className="flex justify-between text-zinc-300 truncate mb-1">
                <span className="truncate">{u.name}</span>
                <span className="text-cyan-400 ml-2">{Math.round(u.progress * 100)}%</span>
              </div>
              <div className="h-1 bg-[#222731] rounded overflow-hidden">
                <div
                  className="h-full bg-cyan-400 transition-all duration-150"
                  style={{ width: `${Math.round(u.progress * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Media grid */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {filtered.length === 0 ? (
          <div
            onClick={() => fileInputRef.current?.click()}
            className="h-full min-h-[160px] flex flex-col items-center justify-center text-center border border-dashed border-[#2b313e] rounded-lg p-4 text-zinc-500 hover:border-cyan-500/50 hover:text-zinc-300 transition-colors cursor-pointer"
          >
            <Upload className="w-6 h-6 mb-2 opacity-70" />
            <p className="text-xs font-medium">Drop video, audio, or images here</p>
            <p className="text-[11px] text-zinc-500 mt-1">or click to browse files</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {filtered.map((item) => (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-cutline-media', JSON.stringify(item));
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                className="group relative flex flex-col rounded-md overflow-hidden bg-[#191d26] border border-[#262c38] hover:border-cyan-500/50 transition-colors cursor-grab active:cursor-grabbing"
              >
                <div className="relative aspect-video bg-[#0b0d10] flex items-center justify-center overflow-hidden">
                  {item.type === 'audio' ? (
                    <div className="flex flex-col items-center justify-center text-emerald-400/80">
                      <Music className="w-6 h-6" />
                    </div>
                  ) : (
                    <img
                      src={`/api/media/${item.id}/thumbnail`}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      loading="lazy"
                    />
                  )}

                  {/* Duration / type badge */}
                  <span className="absolute bottom-1 right-1 px-1.5 py-0.5 text-[10px] font-medium rounded bg-black/75 text-zinc-200 tabular-nums">
                    {formatDurationShort(item.duration)}
                  </span>

                  {/* Type icon */}
                  <span className="absolute top-1 left-1 p-1 rounded bg-black/60 text-zinc-300">
                    {item.type === 'video' && <Film className="w-3 h-3 text-sky-400" />}
                    {item.type === 'image' && <ImageIcon className="w-3 h-3 text-violet-400" />}
                    {item.type === 'audio' && <Volume2 className="w-3 h-3 text-emerald-400" />}
                  </span>

                  {/* Hover actions */}
                  <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToTimeline(item);
                      }}
                      title="Add to timeline"
                      className="p-1.5 rounded-full bg-cyan-500 text-zinc-950 hover:bg-cyan-400 transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteMedia(item);
                      }}
                      title="Delete media"
                      className="p-1.5 rounded-full bg-zinc-800/90 text-zinc-300 hover:bg-red-500 hover:text-white transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="px-2 py-1.5">
                  <div className="text-[11px] font-medium text-zinc-200 truncate" title={item.name}>
                    {item.name}
                  </div>
                  <div className="text-[10px] text-zinc-500 truncate">
                    {item.width && item.height ? `${item.width}×${item.height}` : 'Audio'}
                    {item.type === 'video' && !item.hasAudio ? ' · Silent' : ''}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
