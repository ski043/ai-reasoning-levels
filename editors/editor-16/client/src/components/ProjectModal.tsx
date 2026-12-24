import { FolderPlus, X } from 'lucide-react';
import { useState } from 'react';
import { useEditorStore } from '../store/editorStore';

const FORMATS = [
  { name: 'YouTube 1080p (16:9)', width: 1920, height: 1080, fps: 30 },
  { name: 'Shorts / Reels / TikTok (9:16)', width: 1080, height: 1920, fps: 30 },
  { name: 'YouTube 60fps (16:9)', width: 1920, height: 1080, fps: 60 },
  { name: 'Square Social (1:1)', width: 1080, height: 1080, fps: 30 },
  { name: '4K Cinema (16:9)', width: 3840, height: 2160, fps: 24 },
];

export function ProjectModal() {
  const open = useEditorStore((s) => s.projectModalOpen);
  const setOpen = useEditorStore((s) => s.setProjectModalOpen);
  const createNewProject = useEditorStore((s) => s.createNewProject);

  const [name, setName] = useState('New Video');
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [fps, setFps] = useState(30);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await createNewProject({ name, width, height, fps });
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={() => setOpen(false)}
    >
      <div
        className="w-full max-w-md rounded-xl bg-[#141720] border border-[#282e3e] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-3.5 border-b border-[#222736] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-slate-100">Create new project</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void submit(e)} className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-slate-400 block">Project name</label>
            <input
              autoFocus
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-9 px-3 rounded-md bg-[#0c0e14] border border-[#282e3f] text-sm text-white outline-none focus:border-amber-500"
              placeholder="My YouTube Episode"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-slate-400 block">Format preset</label>
            <div className="space-y-1">
              {FORMATS.map((f) => {
                const selected = width === f.width && height === f.height && fps === f.fps;
                return (
                  <button
                    key={f.name}
                    type="button"
                    onClick={() => {
                      setWidth(f.width);
                      setHeight(f.height);
                      setFps(f.fps);
                    }}
                    className={`w-full px-3 py-2 rounded-md text-left text-xs flex items-center justify-between border cursor-pointer ${
                      selected
                        ? 'bg-amber-500/15 border-amber-500/50 text-amber-200'
                        : 'bg-[#0e1016] border-[#222736] text-slate-300 hover:bg-[#191d28]'
                    }`}
                  >
                    <span className="font-medium">{f.name}</span>
                    <span className="text-slate-400 tabular-nums font-mono-code">
                      {f.width}×{f.height} · {f.fps}fps
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Width</label>
              <input
                type="number"
                value={width}
                min={16}
                max={7680}
                onChange={(e) => setWidth(Number.parseInt(e.target.value, 10) || 1920)}
                className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-white tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">Height</label>
              <input
                type="number"
                value={height}
                min={16}
                max={7680}
                onChange={(e) => setHeight(Number.parseInt(e.target.value, 10) || 1080)}
                className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-white tabular-nums"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-400 block mb-1">FPS</label>
              <input
                type="number"
                value={fps}
                min={1}
                max={120}
                onChange={(e) => setFps(Number.parseInt(e.target.value, 10) || 30)}
                className="w-full h-8 px-2 rounded bg-[#0c0e14] border border-[#262c3b] text-xs text-white tabular-nums"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-9 px-4 rounded-md bg-[#1d2230] hover:bg-[#272e40] text-xs text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="h-9 px-4 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs cursor-pointer"
            >
              Create project
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
