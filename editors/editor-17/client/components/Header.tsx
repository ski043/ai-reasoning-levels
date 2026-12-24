import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Film,
  FolderPlus,
  Keyboard,
  Loader2,
  Plus,
  Redo2,
  RefreshCw,
  Scissors,
  Trash2,
  Undo2,
  AlertTriangle,
} from 'lucide-react';
import { useEditorStore } from '../store/editorStore.ts';

const PROJECT_PRESETS = [
  { label: 'YouTube 16:9 (1080p)', width: 1920, height: 1080, fps: 30 },
  { label: 'YouTube 4K (2160p)', width: 3840, height: 2160, fps: 30 },
  { label: 'Shorts / Reels 9:16', width: 1080, height: 1920, fps: 30 },
  { label: 'Square 1:1 (1080p)', width: 1080, height: 1080, fps: 30 },
  { label: 'Smooth 60fps 1080p', width: 1920, height: 1080, fps: 60 },
  { label: 'HD 720p Fast', width: 1280, height: 720, fps: 30 },
];

export const Header: React.FC = () => {
  const project = useEditorStore((s) => s.project);
  const projects = useEditorStore((s) => s.projects);
  const saveStatus = useEditorStore((s) => s.saveStatus);
  const undoStack = useEditorStore((s) => s.undoStack);
  const redoStack = useEditorStore((s) => s.redoStack);
  const exportsList = useEditorStore((s) => s.exports);

  const openProject = useEditorStore((s) => s.openProject);
  const createNewProject = useEditorStore((s) => s.createNewProject);
  const duplicateCurrentProject = useEditorStore((s) => s.duplicateCurrentProject);
  const deleteProjectById = useEditorStore((s) => s.deleteProjectById);
  const updateProjectMeta = useEditorStore((s) => s.updateProjectMeta);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);
  const setShortcutsModalOpen = useEditorStore((s) => s.setShortcutsModalOpen);
  const reloadCurrentProject = useEditorStore((s) => s.reloadCurrentProject);
  const forceOverwriteConflict = useEditorStore((s) => s.forceOverwriteConflict);
  const flushSaveNow = useEditorStore((s) => s.flushSaveNow);

  const [menuOpen, setMenuOpen] = useState(false);
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');

  // New project dialog form
  const [newName, setNewName] = useState('New Video');
  const [newWidth, setNewWidth] = useState(1920);
  const [newHeight, setNewHeight] = useState(1080);
  const [newFps, setNewFps] = useState(30);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const activeExport = exportsList.find((e) => e.status === 'running' || e.status === 'queued');

  const commitName = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (project && trimmed && trimmed !== project.name) {
      updateProjectMeta({ name: trimmed });
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await createNewProject({
      name: newName.trim() || 'Untitled Video',
      width: Math.max(16, Math.min(8192, Math.round(newWidth))),
      height: Math.max(16, Math.min(8192, Math.round(newHeight))),
      fps: Math.max(1, Math.min(240, newFps)),
    });
    setNewModalOpen(false);
    setNewName('New Video');
  };

  return (
    <>
      <header className="h-11 shrink-0 bg-[#11141a] border-b border-[#232936] px-3 flex items-center justify-between gap-3 select-none z-30">
        {/* Left: Brand + Project Switcher + Editable Name */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center gap-2 pr-2 border-r border-[#232936]">
            <div className="w-6 h-6 rounded-md bg-amber-500 flex items-center justify-center shadow-sm">
              <Scissors className="w-3.5 h-3.5 text-[#0c0e12] stroke-[2.5]" />
            </div>
            <span className="font-semibold text-sm tracking-tight text-white">Cutline</span>
          </div>

          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-300 hover:text-white hover:bg-[#1d222d] transition-colors"
              title="Switch or manage projects"
            >
              <Film className="w-3.5 h-3.5 text-amber-400" />
              <span>Projects</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {menuOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-72 bg-[#161a22] border border-[#2a3242] rounded-lg shadow-2xl py-1.5 z-50">
                <div className="px-3 py-1.5 flex items-center justify-between border-b border-[#232936]">
                  <span className="text-xs font-medium text-slate-400">Your Projects</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setNewModalOpen(true);
                    }}
                    className="flex items-center gap-1 text-xs text-amber-400 hover:text-amber-300 font-medium"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto py-1">
                  {projects.map((p) => {
                    const isCurrent = p.id === project?.id;
                    return (
                      <div
                        key={p.id}
                        className={`group flex items-center justify-between px-3 py-1.5 text-xs cursor-pointer transition-colors ${
                          isCurrent
                            ? 'bg-amber-500/15 text-amber-200'
                            : 'text-slate-300 hover:bg-[#1f2532] hover:text-white'
                        }`}
                        onClick={() => {
                          setMenuOpen(false);
                          if (!isCurrent) void openProject(p.id);
                        }}
                      >
                        <div className="min-w-0 flex-1 pr-2">
                          <div className="truncate font-medium">{p.name}</div>
                          <div className="text-[11px] text-slate-500 font-mono-code">
                            {p.width}×{p.height} · {p.fps}fps
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          {isCurrent && <Check className="w-3.5 h-3.5 text-amber-400" />}
                          {projects.length > 1 && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void deleteProjectById(p.id);
                              }}
                              className="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition-all"
                              title="Delete project"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="border-t border-[#232936] pt-1 px-1.5 flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setNewModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-slate-300 hover:bg-[#1f2532] hover:text-white"
                  >
                    <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                    New Project...
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void duplicateCurrentProject();
                    }}
                    className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-slate-300 hover:bg-[#1f2532] hover:text-white"
                  >
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                    Duplicate Current Project
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Project Title Inline Edit */}
          {project && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-slate-600">/</span>
              {editingName ? (
                <input
                  autoFocus
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={commitName}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitName();
                    if (e.key === 'Escape') setEditingName(false);
                  }}
                  className="bg-[#1b202b] border border-amber-500/60 rounded px-2 py-0.5 text-xs font-medium text-white outline-none w-48"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(project.name);
                    setEditingName(true);
                  }}
                  className="text-xs font-medium text-slate-100 hover:text-amber-300 truncate max-w-[200px] px-1.5 py-0.5 rounded hover:bg-[#1b202b] transition-colors"
                  title="Click to rename project"
                >
                  {project.name}
                </button>
              )}
              <span className="hidden md:inline-block text-[11px] font-mono-code text-slate-500 bg-[#171b24] px-1.5 py-0.5 rounded border border-[#232936]">
                {project.width}×{project.height} · {project.fps}fps
              </span>
            </div>
          )}
        </div>

        {/* Center: Undo/Redo & Autosave Status */}
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-[#171b24] border border-[#232936] rounded-md p-0.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={undo}
              title={
                undoStack.length > 0
                  ? `Undo: ${undoStack[undoStack.length - 1].label} (⌘Z)`
                  : 'Undo (⌘Z)'
              }
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#232a37] disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={redo}
              title={
                redoStack.length > 0
                  ? `Redo: ${redoStack[redoStack.length - 1].label} (⇧⌘Z)`
                  : 'Redo (⇧⌘Z)'
              }
              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-[#232a37] disabled:opacity-30 disabled:pointer-events-none transition-colors"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Autosave status pill */}
          {saveStatus === 'conflict' ? (
            <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-red-500/15 border border-red-500/40 text-xs text-red-300">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Version conflict</span>
              <button
                type="button"
                onClick={() => void reloadCurrentProject()}
                className="underline hover:text-white ml-1"
              >
                Reload
              </button>
              <button
                type="button"
                onClick={() => void forceOverwriteConflict()}
                className="underline hover:text-white ml-1"
              >
                Keep mine
              </button>
            </div>
          ) : saveStatus === 'error' ? (
            <button
              type="button"
              onClick={() => void flushSaveNow(false)}
              className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-red-500/15 border border-red-500/40 text-xs text-red-300 hover:bg-red-500/25"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Save failed — Retry</span>
            </button>
          ) : (
            <div
              className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-slate-400"
              title="All edits autosave automatically"
            >
              {saveStatus === 'saving' ? (
                <>
                  <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
                  <span className="text-slate-300">Saving...</span>
                </>
              ) : saveStatus === 'dirty' ? (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                  <span>Unsaved</span>
                </>
              ) : (
                <>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  <span>Saved</span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Right: Shortcuts + Export CTA */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShortcutsModalOpen(true)}
            className="flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs text-slate-300 hover:text-white hover:bg-[#1d222d] transition-colors"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Shortcuts</span>
          </button>

          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="relative overflow-hidden flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#0c0e12] shadow-sm transition-colors cursor-pointer"
          >
            {activeExport ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Exporting {Math.round(activeExport.progress * 100)}%</span>
              </>
            ) : (
              <>
                <Download className="w-3.5 h-3.5 stroke-[2.5]" />
                <span>Export MP4</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* New Project Modal */}
      {newModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setNewModalOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreate}
            className="w-full max-w-md bg-[#151921] border border-[#2a3242] rounded-xl shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-3.5 border-b border-[#232936] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FolderPlus className="w-4 h-4 text-amber-400" />
                <h2 className="text-sm font-semibold text-white">Create New Project</h2>
              </div>
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Cancel
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Project Name</label>
                <input
                  autoFocus
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-[#0e1116] border border-[#2a3242] focus:border-amber-500 rounded-lg px-3 py-2 text-sm text-white outline-none"
                  placeholder="My YouTube Video"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1.5">Format Presets</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {PROJECT_PRESETS.map((preset) => {
                    const active =
                      newWidth === preset.width &&
                      newHeight === preset.height &&
                      newFps === preset.fps;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setNewWidth(preset.width);
                          setNewHeight(preset.height);
                          setNewFps(preset.fps);
                        }}
                        className={`text-left px-2.5 py-2 rounded-lg border text-xs transition-colors ${
                          active
                            ? 'bg-amber-500/15 border-amber-500/60 text-amber-200'
                            : 'bg-[#101319] border-[#232936] text-slate-300 hover:border-[#364054]'
                        }`}
                      >
                        <div className="font-medium truncate">{preset.label}</div>
                        <div className="text-[11px] font-mono-code text-slate-500">
                          {preset.width}×{preset.height} · {preset.fps}fps
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Width</label>
                  <input
                    type="number"
                    min={16}
                    max={8192}
                    value={newWidth}
                    onChange={(e) => setNewWidth(Number(e.target.value))}
                    className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2.5 py-1.5 text-xs font-mono-code text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Height</label>
                  <input
                    type="number"
                    min={16}
                    max={8192}
                    value={newHeight}
                    onChange={(e) => setNewHeight(Number(e.target.value))}
                    className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2.5 py-1.5 text-xs font-mono-code text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Frame Rate</label>
                  <input
                    type="number"
                    min={1}
                    max={240}
                    step="any"
                    value={newFps}
                    onChange={(e) => setNewFps(Number(e.target.value))}
                    className="w-full bg-[#0e1116] border border-[#2a3242] rounded-md px-2.5 py-1.5 text-xs font-mono-code text-white"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3 bg-[#10131a] border-t border-[#232936] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="px-3 py-1.5 rounded-md text-xs text-slate-300 hover:bg-[#1e2430]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded-md text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#0c0e12]"
              >
                Create Project
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
};
