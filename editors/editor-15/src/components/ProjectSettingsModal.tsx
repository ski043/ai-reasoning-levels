import { Settings, X } from 'lucide-react';
import { useState } from 'react';
import type { Project } from '../types';
import { RESOLUTION_PRESETS } from '../utils/timeline';

interface ProjectSettingsModalProps {
  project: Project;
  onSave: (patch: { name: string; width: number; height: number; fps: number }) => void;
  onClose: () => void;
}

export function ProjectSettingsModal({ project, onSave, onClose }: ProjectSettingsModalProps) {
  const [name, setName] = useState(project.name);
  const [width, setWidth] = useState(project.width);
  const [height, setHeight] = useState(project.height);
  const [fps, setFps] = useState(project.fps);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const w = Math.max(16, Math.min(7680, Math.round(width / 2) * 2));
    const h = Math.max(16, Math.min(4320, Math.round(height / 2) * 2));
    const f = Math.max(1, Math.min(120, fps));
    onSave({ name: name.trim() || project.name, width: w, height: h, fps: f });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#151820] border border-[#2a2f3d] rounded-xl shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#232733] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-blue-400" />
            <h2 className="text-sm font-semibold text-white">Project settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-[#232734] text-[#8b93a7] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs text-[#9aa3b8] block">Project name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full bg-[#0e1015] border border-[#2b3140] focus:border-blue-500 rounded-md px-3 py-1.5 text-sm text-white outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs text-[#9aa3b8] block">Format presets</label>
            <div className="grid grid-cols-2 gap-1.5">
              {RESOLUTION_PRESETS.map((p) => (
                <button
                  type="button"
                  key={p.label}
                  onClick={() => {
                    setWidth(p.width);
                    setHeight(p.height);
                  }}
                  className={`px-2.5 py-1.5 rounded-md border text-left text-xs transition-colors cursor-pointer ${
                    width === p.width && height === p.height
                      ? 'bg-blue-500/20 border-blue-500 text-blue-200'
                      : 'bg-[#181b23] border-[#262b38] hover:border-[#384054] text-[#d5d9e2]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="text-xs text-[#9aa3b8] block mb-1">Width</label>
              <input
                type="number"
                value={width}
                onChange={(e) => setWidth(Number(e.target.value))}
                className="w-full bg-[#0e1015] border border-[#2b3140] rounded-md px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="text-xs text-[#9aa3b8] block mb-1">Height</label>
              <input
                type="number"
                value={height}
                onChange={(e) => setHeight(Number(e.target.value))}
                className="w-full bg-[#0e1015] border border-[#2b3140] rounded-md px-2.5 py-1.5 text-xs font-mono text-white outline-none"
              />
            </div>
            <div>
              <label className="text-xs text-[#9aa3b8] block mb-1">Frame rate</label>
              <select
                value={fps}
                onChange={(e) => setFps(Number(e.target.value))}
                className="w-full bg-[#0e1015] border border-[#2b3140] rounded-md px-2 py-1.5 text-xs font-mono text-white outline-none"
              >
                <option value={24}>24 fps</option>
                <option value={25}>25 fps</option>
                <option value={30}>30 fps</option>
                <option value={60}>60 fps</option>
              </select>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 bg-[#101218] border-t border-[#232733] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-md bg-[#1f2430] hover:bg-[#2a3040] text-xs text-[#cbd2e1] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white cursor-pointer"
          >
            Apply settings
          </button>
        </div>
      </form>
    </div>
  );
}
