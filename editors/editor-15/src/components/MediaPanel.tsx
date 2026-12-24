import { Film, Image as ImageIcon, Layers, Music, Plus, Trash2, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { getMediaThumbUrl } from '../api';
import type { MediaItem, MediaType } from '../types';
import { formatDurationShort } from '../utils/timeline';

export interface UploadTask {
  id: string;
  name: string;
  progress: number;
  error?: string;
}

interface MediaPanelProps {
  media: MediaItem[];
  uploads: UploadTask[];
  onUploadFiles: (files: FileList | File[]) => void;
  onAddToTimeline: (item: MediaItem) => void;
  onAddAsOverlay: (item: MediaItem) => void;
  onAddAsAudio: (item: MediaItem) => void;
  onDeleteMedia: (id: string) => void;
}

export function MediaPanel({
  media,
  uploads,
  onUploadFiles,
  onAddToTimeline,
  onAddAsOverlay,
  onAddAsAudio,
  onDeleteMedia,
}: MediaPanelProps) {
  const [filter, setFilter] = useState<'all' | MediaType>('all');
  const [dragActive, setDragActive] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const filtered = filter === 'all' ? media : media.filter((m) => m.type === filter);

  return (
    <div
      className="flex flex-col h-full overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragActive(true);
        }
      }}
      onDragLeave={() => setDragActive(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          setDragActive(false);
          onUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      {/* Import Button & Dropzone */}
      <div className="p-3 border-b border-[#232733]">
        <input
          ref={inputRef}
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
        <button
          onClick={() => inputRef.current?.click()}
          className={`w-full py-2.5 px-3 rounded-lg border border-dashed flex items-center justify-center gap-2 text-xs font-medium transition-colors cursor-pointer ${
            dragActive
              ? 'border-blue-400 bg-blue-500/15 text-blue-200'
              : 'border-[#33394a] hover:border-blue-500/70 bg-[#181b23] hover:bg-[#1e222d] text-[#d5d9e2]'
          }`}
        >
          <Upload className="w-4 h-4 text-blue-400" />
          <span>Import media or drop files</span>
        </button>

        {/* Filter Pills */}
        <div className="flex items-center gap-1 mt-2.5">
          {(['all', 'video', 'audio', 'image'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-2.5 py-1 rounded-md text-xs capitalize transition-colors cursor-pointer ${
                filter === f
                  ? 'bg-blue-500/20 text-blue-300 font-medium'
                  : 'text-[#8b93a7] hover:text-[#d5d9e2] hover:bg-[#1d212b]'
              }`}
            >
              {f === 'all' ? `All (${media.length})` : f}
            </button>
          ))}
        </div>
      </div>

      {/* Active Uploads */}
      {uploads.length > 0 && (
        <div className="px-3 py-2 border-b border-[#232733] space-y-1.5 bg-[#101218]">
          {uploads.map((u) => (
            <div key={u.id} className="text-xs">
              <div className="flex items-center justify-between text-[#c7cddb] mb-1">
                <span className="truncate pr-2">{u.name}</span>
                <span className={u.error ? 'text-red-400' : 'text-blue-400'}>
                  {u.error ? 'Failed' : `${Math.round(u.progress * 100)}%`}
                </span>
              </div>
              {u.error ? (
                <div className="text-[11px] text-red-400 truncate">{u.error}</div>
              ) : (
                <div className="h-1 bg-[#232733] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-150"
                    style={{ width: `${Math.round(u.progress * 100)}%` }}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Media Grid */}
      <div className="flex-1 overflow-y-auto p-3">
        {filtered.length === 0 ? (
          <div className="h-44 flex flex-col items-center justify-center text-center text-[#7c8498] px-4">
            <Film className="w-8 h-8 mb-2 opacity-40" />
            <p className="text-xs font-medium text-[#9aa3b8]">No media yet</p>
            <p className="text-[11px] mt-1">Drag video, audio, or image files here to start editing.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {filtered.map((item) => (
              <div
                key={item.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/x-cutline-media', item.id);
                  e.dataTransfer.effectAllowed = 'copy';
                }}
                onDoubleClick={() => onAddToTimeline(item)}
                className="group relative bg-[#181b23] border border-[#262b38] hover:border-blue-500/60 rounded-lg overflow-hidden transition-colors cursor-grab active:cursor-grabbing"
              >
                {/* Thumbnail */}
                <div className="aspect-video bg-[#0c0d10] relative flex items-center justify-center overflow-hidden">
                  {item.type === 'audio' ? (
                    <div className="flex flex-col items-center justify-center text-emerald-400/80">
                      <Music className="w-6 h-6" />
                    </div>
                  ) : (
                    <img
                      src={getMediaThumbUrl(item.id, item.duration ? Math.min(1, item.duration * 0.25) : 0, 200)}
                      alt={item.name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  )}

                  {/* Duration / Type badge */}
                  <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white">
                    {formatDurationShort(item.duration)}
                  </span>

                  <span className="absolute top-1 left-1 p-1 rounded bg-black/65 text-[#cbd2e1]">
                    {item.type === 'video' && <Film className="w-3 h-3" />}
                    {item.type === 'audio' && <Music className="w-3 h-3 text-emerald-400" />}
                    {item.type === 'image' && <ImageIcon className="w-3 h-3 text-amber-400" />}
                  </span>

                  {/* Hover Quick Actions */}
                  <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onAddToTimeline(item);
                      }}
                      title="Add to timeline"
                      className="p-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white shadow cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    {(item.type === 'video' || item.type === 'image') && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddAsOverlay(item);
                        }}
                        title="Add as Picture-in-Picture overlay"
                        className="p-1.5 rounded-md bg-purple-600 hover:bg-purple-500 text-white shadow cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {item.type === 'video' && item.hasAudio && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddAsAudio(item);
                        }}
                        title="Add audio only to audio track"
                        className="p-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white shadow cursor-pointer"
                      >
                        <Music className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteMedia(item.id);
                      }}
                      title="Delete media"
                      className="p-1.5 rounded-md bg-[#262b38] hover:bg-red-600 text-white shadow cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Info */}
                <div className="px-2 py-1.5">
                  <div className="text-[11px] font-medium text-[#e2e6f0] truncate" title={item.name}>
                    {item.name}
                  </div>
                  <div className="text-[10px] text-[#7c8498] truncate">
                    {item.width && item.height ? `${item.width}×${item.height}` : 'Audio'}
                    {item.type === 'video' && !item.hasAudio ? ' · No sound' : ''}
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
