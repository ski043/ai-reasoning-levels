import {
  Check,
  ChevronDown,
  Download,
  Film,
  FolderPlus,
  HelpCircle,
  Loader2,
  Redo2,
  Settings,
  Trash2,
  Undo2,
  AlertTriangle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { Project } from '../types';

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'conflict' | 'error';

interface HeaderProps {
  project: Project;
  projects: Project[];
  saveStatus: SaveStatus;
  saveError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRenameProject: (name: string) => void;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onDeleteProject: (id: string) => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
  onOpenShortcuts: () => void;
  onReloadProject: () => void;
}

export function Header({
  project,
  projects,
  saveStatus,
  saveError,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onRenameProject,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onOpenSettings,
  onOpenExport,
  onOpenShortcuts,
  onReloadProject,
}: HeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setNameDraft(project.name);
  }, [project.id, project.name]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const commitName = () => {
    setEditingName(false);
    const trimmed = nameDraft.trim();
    if (trimmed && trimmed !== project.name) {
      onRenameProject(trimmed);
    } else {
      setNameDraft(project.name);
    }
  };

  return (
    <header className="h-12 bg-[#13151a] border-b border-[#232733] px-3 flex items-center justify-between gap-3 shrink-0 select-none z-30">
      {/* Left: Logo + Project Switcher */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 pr-2 border-r border-[#232733]">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-400 flex items-center justify-center shadow-sm">
            <Film className="w-4 h-4 text-white" />
          </div>
          <span className="font-semibold text-sm tracking-tight text-white">Cutline</span>
        </div>

        {/* Project Name + Switcher */}
        <div className="relative flex items-center gap-1" ref={menuRef}>
          {editingName ? (
            <input
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={commitName}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitName();
                if (e.key === 'Escape') {
                  setNameDraft(project.name);
                  setEditingName(false);
                }
              }}
              className="bg-[#0c0d10] border border-blue-500 rounded px-2 py-1 text-sm text-white outline-none w-48"
            />
          ) : (
            <button
              onDoubleClick={() => setEditingName(true)}
              onClick={() => setMenuOpen((o) => !o)}
              title="Click to switch projects, double-click to rename"
              className="flex items-center gap-1.5 px-2.5 py-1 rounded-md hover:bg-[#1e222c] text-sm font-medium text-[#e8eaef] transition-colors max-w-[220px]"
            >
              <span className="truncate">{project.name}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#8b93a7] shrink-0" />
            </button>
          )}

          {menuOpen && (
            <div className="absolute left-0 top-full mt-1.5 w-64 bg-[#181b23] border border-[#2b303e] rounded-lg shadow-2xl py-1.5 z-50">
              <div className="px-3 py-1 text-xs text-[#8b93a7] flex items-center justify-between">
                <span>Projects ({projects.length})</span>
                <button
                  onClick={() => {
                    setMenuOpen(false);
                    onCreateProject();
                  }}
                  className="flex items-center gap-1 text-blue-400 hover:text-blue-300 font-medium"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  New
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto mt-1">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between px-3 py-1.5 text-sm cursor-pointer transition-colors ${
                      p.id === project.id ? 'bg-blue-500/15 text-blue-300' : 'hover:bg-[#232734] text-[#d5d9e2]'
                    }`}
                    onClick={() => {
                      setMenuOpen(false);
                      if (p.id !== project.id) onSelectProject(p.id);
                    }}
                  >
                    <div className="truncate pr-2">
                      <div className="truncate font-medium">{p.name}</div>
                      <div className="text-[11px] text-[#7c8498]">
                        {p.width}×{p.height} · {p.fps} fps
                      </div>
                    </div>
                    {projects.length > 1 && (
                      <button
                        title="Delete project"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpen(false);
                          onDeleteProject(p.id);
                        }}
                        className="p-1 rounded hover:bg-red-500/20 text-[#7c8498] hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={onOpenSettings}
          title="Project resolution & frame rate settings"
          className="flex items-center gap-1.5 px-2 py-1 rounded-md text-xs text-[#9aa3b8] hover:text-white hover:bg-[#1e222c] transition-colors"
        >
          <Settings className="w-3.5 h-3.5" />
          <span>
            {project.width}×{project.height} · {project.fps}fps
          </span>
        </button>
      </div>

      {/* Center: Save status + Undo/Redo */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 bg-[#0e1015] border border-[#232733] rounded-md p-0.5">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Cmd/Ctrl+Z)"
            className="p-1.5 rounded text-[#c7cddb] hover:bg-[#1f2430] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Cmd/Ctrl+Shift+Z)"
            className="p-1.5 rounded text-[#c7cddb] hover:bg-[#1f2430] disabled:opacity-35 disabled:hover:bg-transparent transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs bg-[#0e1015] border border-[#232733]">
          {saveStatus === 'saved' && (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              <span className="text-[#9aa3b8]">Saved</span>
            </>
          )}
          {saveStatus === 'saving' && (
            <>
              <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin" />
              <span className="text-blue-300">Saving…</span>
            </>
          )}
          {saveStatus === 'unsaved' && <span className="text-amber-300">Unsaved changes</span>}
          {(saveStatus === 'conflict' || saveStatus === 'error') && (
            <button
              onClick={onReloadProject}
              title={saveError || 'Click to reload latest version'}
              className="flex items-center gap-1 text-red-400 hover:text-red-300"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>{saveStatus === 'conflict' ? 'Version conflict — Reload' : 'Save error'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Right: Shortcuts + Export */}
      <div className="flex items-center gap-2">
        <button
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          className="p-1.5 rounded-md text-[#9aa3b8] hover:text-white hover:bg-[#1e222c] transition-colors"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          onClick={onOpenExport}
          className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white text-xs font-medium shadow-sm transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export MP4</span>
        </button>
      </div>
    </header>
  );
}
