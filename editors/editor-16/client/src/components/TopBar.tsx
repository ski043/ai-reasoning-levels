import {
  Check,
  ChevronDown,
  Clapperboard,
  Download,
  FolderPlus,
  Keyboard,
  Loader2,
  Redo2,
  Trash2,
  Undo2,
  AlertCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useEditorStore } from '../store/editorStore';

const RESOLUTION_PRESETS = [
  { label: '16:9 YouTube (1080p)', width: 1920, height: 1080 },
  { label: '9:16 Shorts / Reels', width: 1080, height: 1920 },
  { label: '1:1 Square', width: 1080, height: 1080 },
  { label: '4K UHD (2160p)', width: 3840, height: 2160 },
  { label: '720p HD', width: 1280, height: 720 },
];

export function TopBar() {
  const project = useEditorStore((s) => s.project);
  const projects = useEditorStore((s) => s.projects);
  const past = useEditorStore((s) => s.past);
  const future = useEditorStore((s) => s.future);
  const saveState = useEditorStore((s) => s.saveState);
  const saveError = useEditorStore((s) => s.saveError);
  const undo = useEditorStore((s) => s.undo);
  const redo = useEditorStore((s) => s.redo);
  const openProject = useEditorStore((s) => s.openProject);
  const deleteCurrentProject = useEditorStore((s) => s.deleteCurrentProject);
  const updateProjectSettings = useEditorStore((s) => s.updateProjectSettings);
  const setExportModalOpen = useEditorStore((s) => s.setExportModalOpen);
  const setShortcutsModalOpen = useEditorStore((s) => s.setShortcutsModalOpen);
  const setProjectModalOpen = useEditorStore((s) => s.setProjectModalOpen);
  const flushSave = useEditorStore((s) => s.flushSave);

  const [menuOpen, setMenuOpen] = useState(false);
  const [resMenuOpen, setResMenuOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState('');

  const menuRef = useRef<HTMLDivElement>(null);
  const resRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
      if (resRef.current && !resRef.current.contains(e.target as Node)) setResMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const commitName = () => {
    setEditingName(false);
    if (!project) return;
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== project.name) {
      updateProjectSettings({ name: trimmed });
    }
  };

  return (
    <header className="h-12 shrink-0 bg-[#111319] border-b border-[#222633] px-3 flex items-center justify-between gap-3 z-30">
      {/* Left: Brand & Project Selector */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 pr-2 border-r border-[#222633]">
          <div className="w-7 h-7 rounded-md bg-amber-500/15 border border-amber-500/35 flex items-center justify-center text-amber-400">
            <Clapperboard className="w-4 h-4" />
          </div>
          <span className="font-semibold text-[15px] tracking-tight text-slate-100">Cutline</span>
        </div>

        {/* Project Switcher */}
        <div className="relative" ref={menuRef}>
          {editingName ? (
            <input
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName();
                if (e.key === 'Escape') setEditingName(false);
              }}
              className="h-7 px-2 rounded bg-[#1a1e28] border border-amber-500/60 text-sm text-white outline-none w-48"
            />
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="h-7 px-2.5 rounded-md hover:bg-[#1c202c] flex items-center gap-1.5 text-sm font-medium text-slate-200 transition-colors max-w-[220px]"
                title="Switch or manage projects"
              >
                <span className="truncate">{project?.name ?? 'Loading...'}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
              {project && (
                <button
                  type="button"
                  onClick={() => {
                    setNameDraft(project.name);
                    setEditingName(true);
                  }}
                  className="text-xs text-slate-500 hover:text-slate-300 px-1.5 py-0.5 rounded hover:bg-[#1c202c]"
                  title="Rename project"
                >
                  Rename
                </button>
              )}
            </div>
          )}

          {menuOpen && (
            <div className="absolute left-0 top-9 w-72 rounded-lg bg-[#161922] border border-[#2a3040] shadow-2xl py-1.5 z-50">
              <div className="px-3 py-1.5 text-xs text-slate-400 flex items-center justify-between border-b border-[#232836]">
                <span>Projects ({projects.length})</span>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setProjectModalOpen(true);
                  }}
                  className="flex items-center gap-1 text-amber-400 hover:text-amber-300 font-medium"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  New project
                </button>
              </div>
              <div className="max-h-64 overflow-y-auto py-1">
                {projects.map((p) => {
                  const active = p.id === project?.id;
                  return (
                    <div
                      key={p.id}
                      className={`px-3 py-2 flex items-center justify-between gap-2 text-sm cursor-pointer transition-colors ${
                        active ? 'bg-amber-500/12 text-amber-300' : 'text-slate-300 hover:bg-[#1f2431]'
                      }`}
                      onClick={() => {
                        setMenuOpen(false);
                        if (!active) void openProject(p.id);
                      }}
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium">{p.name}</div>
                        <div className="text-[11px] text-slate-500 tabular-nums">
                          {p.width}×{p.height} · {p.fps} fps
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpen(false);
                          void deleteCurrentProject(p.id);
                        }}
                        className="p-1 rounded text-slate-500 hover:text-rose-400 hover:bg-rose-500/10"
                        title="Delete project"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Format / Aspect Quick Selector */}
        {project && (
          <div className="relative" ref={resRef}>
            <button
              type="button"
              onClick={() => setResMenuOpen((o) => !o)}
              className="h-7 px-2 rounded-md bg-[#181b24] hover:bg-[#202533] border border-[#272d3d] text-xs text-slate-300 tabular-nums flex items-center gap-1.5"
              title="Project resolution & frame rate"
            >
              <span>
                {project.width}×{project.height}
              </span>
              <span className="text-slate-500">·</span>
              <span>{project.fps} fps</span>
            </button>
            {resMenuOpen && (
              <div className="absolute left-0 top-9 w-56 rounded-lg bg-[#161922] border border-[#2a3040] shadow-2xl py-1.5 z-50">
                <div className="px-3 py-1 text-xs text-slate-400">Canvas format</div>
                {RESOLUTION_PRESETS.map((preset) => {
                  const selected = project.width === preset.width && project.height === preset.height;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        updateProjectSettings({ width: preset.width, height: preset.height });
                        setResMenuOpen(false);
                      }}
                      className={`w-full px-3 py-1.5 text-left text-xs flex items-center justify-between hover:bg-[#202534] ${
                        selected ? 'text-amber-400 font-medium' : 'text-slate-300'
                      }`}
                    >
                      <span>{preset.label}</span>
                      {selected && <Check className="w-3.5 h-3.5" />}
                    </button>
                  );
                })}
                <div className="border-t border-[#232836] mt-1 pt-1.5 px-3 flex items-center justify-between gap-1">
                  <span className="text-xs text-slate-400">Frame rate</span>
                  <div className="flex gap-1">
                    {[24, 30, 60].map((fps) => (
                      <button
                        key={fps}
                        type="button"
                        onClick={() => {
                          updateProjectSettings({ fps });
                          setResMenuOpen(false);
                        }}
                        className={`px-2 py-0.5 rounded text-xs tabular-nums ${
                          project.fps === fps
                            ? 'bg-amber-500 text-slate-950 font-semibold'
                            : 'bg-[#202533] text-slate-300 hover:bg-[#2a3042]'
                        }`}
                      >
                        {fps}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Center: Undo / Redo & Save Status */}
      <div className="flex items-center gap-3">
        <div className="flex items-center bg-[#181b24] border border-[#262b3a] rounded-md p-0.5">
          <button
            type="button"
            disabled={past.length === 0}
            onClick={undo}
            className="h-6 px-2 rounded text-slate-300 hover:bg-[#242938] disabled:opacity-30 disabled:hover:bg-transparent flex items-center gap-1 text-xs"
            title="Undo (Cmd/Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <div className="w-px h-3.5 bg-[#272d3d]" />
          <button
            type="button"
            disabled={future.length === 0}
            onClick={redo}
            className="h-6 px-2 rounded text-slate-300 hover:bg-[#242938] disabled:opacity-30 disabled:hover:bg-transparent flex items-center gap-1 text-xs"
            title="Redo (Cmd/Ctrl+Shift+Z)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => void flushSave(false)}
          className="flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors"
          title={saveError ?? 'Auto-saves automatically on every edit'}
        >
          {saveState === 'saving' || saveState === 'dirty' ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              <span>Saving...</span>
            </>
          ) : saveState === 'error' ? (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-rose-400" />
              <span className="text-rose-400">Save error — retry</span>
            </>
          ) : (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span>Saved</span>
            </>
          )}
        </button>
      </div>

      {/* Right: Shortcuts & Export */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShortcutsModalOpen(true)}
          className="h-8 px-2.5 rounded-md bg-[#181b24] hover:bg-[#212634] border border-[#262b3a] text-xs text-slate-300 flex items-center gap-1.5"
          title="Keyboard shortcuts (?)"
        >
          <Keyboard className="w-3.5 h-3.5 text-slate-400" />
          <span className="hidden sm:inline">Shortcuts</span>
        </button>

        <button
          type="button"
          onClick={() => setExportModalOpen(true)}
          className="h-8 px-3.5 rounded-md bg-amber-500 hover:bg-amber-400 active:bg-amber-600 text-slate-950 font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
          title="Export MP4 video (Cmd/Ctrl+E)"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export MP4</span>
        </button>
      </div>
    </header>
  );
}
