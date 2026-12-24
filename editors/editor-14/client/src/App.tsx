import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Film,
  FolderPlus,
  Keyboard,
  Loader2,
  Redo2,
  Undo2,
} from 'lucide-react';
import {
  getProjectDuration,
  type AudioItem,
  type ClipItem,
  type MediaItem,
  type Project,
  type TitleItem,
} from '../../shared/types.js';
import {
  createProject,
  deleteMedia,
  fetchMedia,
  fetchProject,
  fetchProjects,
  saveProject,
  uploadMediaFile,
} from './api.js';
import { useHistory } from './hooks/useHistory.js';
import { MediaBin } from './components/MediaBin.js';
import { PreviewMonitor, type Selection } from './components/PreviewMonitor.js';
import { Inspector } from './components/Inspector.js';
import { Timeline } from './components/Timeline.js';
import { ExportModal } from './components/ExportModal.js';
import { ShortcutsModal } from './components/ShortcutsModal.js';
import { genId, resolveNonOverlappingStart, roundTime } from './utils/time.js';

export default function App() {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [uploads, setUploads] = useState<Array<{ id: string; name: string; progress: number }>>([]);
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  const [snapping, setSnapping] = useState(true);
  const [pxPerSec, setPxPerSec] = useState(60);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty'>('saved');
  const [toast, setToast] = useState<string | null>(null);
  const [showExport, setShowExport] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const history = useHistory<Project>(null);
  const project = history.present;

  const lastSavedJsonRef = useRef<string>('');
  const savingRef = useRef(false);
  const projectRef = useRef<Project | null>(null);
  projectRef.current = project;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 3500);
  }, []);

  const mediaMap = useMemo(() => {
    const m = new Map<string, MediaItem>();
    for (const item of media) m.set(item.id, item);
    return m;
  }, [media]);

  const totalDuration = useMemo(() => {
    if (!project) return 0;
    return getProjectDuration(project);
  }, [project]);

  const openProject = useCallback(
    (p: Project) => {
      history.reset(p);
      lastSavedJsonRef.current = JSON.stringify({ ...p, version: undefined });
      setSaveState('saved');
      setPlayhead(0);
      setIsPlaying(false);
      setSelection(null);
      const url = new URL(window.location.href);
      url.searchParams.set('project', p.id);
      window.history.replaceState({}, '', url.toString());
    },
    [history]
  );

  // Initial load: media + projects + URL ?project={id}
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [mList, pList] = await Promise.all([fetchMedia(), fetchProjects()]);
        if (cancelled) return;
        setMedia(mList);
        setProjects(pList);

        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get('project');
        if (requestedId) {
          try {
            const p = await fetchProject(requestedId);
            if (!cancelled) openProject(p);
            return;
          } catch {
            // fall through to first project or create new
          }
        }

        if (pList.length > 0) {
          openProject(pList[0]);
        } else {
          const created = await createProject({
            name: 'Untitled Video',
            width: 1920,
            height: 1080,
            fps: 30,
            clips: [],
            audio: [],
            titles: [],
          });
          if (!cancelled) {
            setProjects([created]);
            openProject(created);
          }
        }
      } catch (err) {
        showToast((err as Error).message || 'Failed to load editor data.');
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [openProject, showToast]);

  // Persist project to server
  const persistNow = useCallback(async () => {
    const curr = projectRef.current;
    if (!curr || savingRef.current) return;
    const comparable = JSON.stringify({ ...curr, version: undefined });
    if (comparable === lastSavedJsonRef.current) {
      setSaveState('saved');
      return;
    }
    savingRef.current = true;
    setSaveState('saving');
    try {
      const saved = await saveProject(curr);
      lastSavedJsonRef.current = JSON.stringify({ ...saved, version: undefined });
      // Update version without adding to undo stack
      history.replacePresent((prev) => ({ ...prev, version: saved.version }));
      setProjects((list) => list.map((p) => (p.id === saved.id ? saved : p)));
      setSaveState('saved');
    } catch (err) {
      const status = (err as Error & { status?: number }).status;
      if (status === 409) {
        // Fetch latest version and retry once
        try {
          const latest = await fetchProject(curr.id);
          const merged = { ...curr, version: latest.version };
          const saved = await saveProject(merged);
          lastSavedJsonRef.current = JSON.stringify({ ...saved, version: undefined });
          history.replacePresent((prev) => ({ ...prev, version: saved.version }));
          setProjects((list) => list.map((p) => (p.id === saved.id ? saved : p)));
          setSaveState('saved');
          return;
        } catch {
          // ignore
        }
      }
      setSaveState('dirty');
      showToast((err as Error).message || 'Auto-save failed.');
    } finally {
      savingRef.current = false;
    }
  }, [history, showToast]);

  // Debounced auto-save whenever project changes
  useEffect(() => {
    if (!project) return;
    const comparable = JSON.stringify({ ...project, version: undefined });
    if (comparable === lastSavedJsonRef.current) return;
    setSaveState('dirty');
    const timer = setTimeout(() => {
      persistNow();
    }, 600);
    return () => clearTimeout(timer);
  }, [project, persistNow]);

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;
      setPlayhead((prev) => {
        const next = prev + dt;
        if (totalDuration > 0 && next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration]);

  // Upload files
  const handleUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files);
      for (const file of arr) {
        const uid = genId('up');
        setUploads((u) => [...u, { id: uid, name: file.name, progress: 0 }]);
        try {
          const item = await uploadMediaFile(file, (prog) => {
            setUploads((u) => u.map((x) => (x.id === uid ? { ...x, progress: prog } : x)));
          });
          setMedia((m) => [...m, item]);
        } catch (err) {
          showToast(`${file.name}: ${(err as Error).message}`);
        } finally {
          setUploads((u) => u.filter((x) => x.id !== uid));
        }
      }
    },
    [showToast]
  );

  // Add media to timeline
  const handleAddToTimeline = useCallback(
    (item: MediaItem, atTime?: number, trackHint?: 'video' | 'audio') => {
      history.push((prev) => {
        const placeAsAudio = item.type === 'audio' || (trackHint === 'audio' && item.hasAudio);
        if (placeAsAudio) {
          const dur = item.duration ?? 5;
          const start = atTime !== undefined ? roundTime(atTime) : roundTime(playhead);
          const newAudio: AudioItem = {
            id: genId('a'),
            mediaId: item.id,
            start,
            in: 0,
            out: dur,
            volume: 0.8,
            fadeIn: 0,
            fadeOut: 0,
          };
          setSelection({ type: 'audio', id: newAudio.id });
          return { ...prev, audio: [...prev.audio, newAudio] };
        } else {
          const dur = item.type === 'image' ? 4 : (item.duration ?? 5);
          const endOfClips = prev.clips.reduce((mx, c) => Math.max(mx, c.start + (c.out - c.in)), 0);
          const desired = atTime !== undefined ? atTime : endOfClips;
          const start = resolveNonOverlappingStart(desired, dur, prev.clips);
          const newClip: ClipItem = {
            id: genId('c'),
            mediaId: item.id,
            start,
            in: 0,
            out: dur,
            volume: 1,
            fadeIn: 0,
            fadeOut: 0,
          };
          setSelection({ type: 'clip', id: newClip.id });
          return { ...prev, clips: [...prev.clips, newClip] };
        }
      });
    },
    [history, playhead]
  );

  const handleDeleteMedia = useCallback(
    async (item: MediaItem) => {
      try {
        await deleteMedia(item.id);
        setMedia((m) => m.filter((x) => x.id !== item.id));
      } catch (err) {
        showToast((err as Error).message || 'Could not delete media.');
      }
    },
    [showToast]
  );

  const handleUpdateClip = useCallback(
    (id: string, patch: Partial<ClipItem>, recordHistory = true) => {
      history.push(
        (prev) => ({
          ...prev,
          clips: prev.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }),
        recordHistory
      );
    },
    [history]
  );

  const handleUpdateAudio = useCallback(
    (id: string, patch: Partial<AudioItem>, recordHistory = true) => {
      history.push(
        (prev) => ({
          ...prev,
          audio: prev.audio.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        }),
        recordHistory
      );
    },
    [history]
  );

  const handleUpdateTitle = useCallback(
    (id: string, patch: Partial<TitleItem>, recordHistory = true) => {
      history.push(
        (prev) => ({
          ...prev,
          titles: prev.titles.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }),
        recordHistory
      );
    },
    [history]
  );

  const handleAddTitle = useCallback(() => {
    const start = roundTime(playhead);
    const newTitle: TitleItem = {
      id: genId('t'),
      text: 'Your Title Here',
      start,
      end: roundTime(start + 3),
      x: 0.5,
      y: 0.8,
      size: 0.08,
      color: '#ffffff',
      fontWeight: 700,
      shadow: true,
    };
    history.push((prev) => ({ ...prev, titles: [...prev.titles, newTitle] }));
    setSelection({ type: 'title', id: newTitle.id });
  }, [history, playhead]);

  const handleSplitSelected = useCallback(() => {
    if (!selection || !project) return;
    if (selection.type === 'clip') {
      const clip = project.clips.find((c) => c.id === selection.id);
      if (!clip) return;
      const clipEnd = clip.start + (clip.out - clip.in);
      if (playhead <= clip.start + 0.05 || playhead >= clipEnd - 0.05) {
        showToast('Move playhead inside the clip to split.');
        return;
      }
      const media = mediaMap.get(clip.mediaId);
      const offset = roundTime(playhead - clip.start);
      const leftClip: ClipItem = {
        ...clip,
        out: media?.type === 'image' ? offset : roundTime(clip.in + offset),
        fadeOut: 0,
      };
      const rightClip: ClipItem = {
        ...clip,
        id: genId('c'),
        start: roundTime(playhead),
        in: media?.type === 'image' ? 0 : roundTime(clip.in + offset),
        out: media?.type === 'image' ? roundTime(clip.out - offset) : clip.out,
        fadeIn: 0,
      };
      history.push((prev) => ({
        ...prev,
        clips: prev.clips.flatMap((c) => (c.id === clip.id ? [leftClip, rightClip] : [c])),
      }));
      setSelection({ type: 'clip', id: rightClip.id });
    } else if (selection.type === 'audio') {
      const item = project.audio.find((a) => a.id === selection.id);
      if (!item) return;
      const end = item.start + (item.out - item.in);
      if (playhead <= item.start + 0.05 || playhead >= end - 0.05) {
        showToast('Move playhead inside the audio clip to split.');
        return;
      }
      const offset = roundTime(playhead - item.start);
      const left: AudioItem = { ...item, out: roundTime(item.in + offset), fadeOut: 0 };
      const right: AudioItem = {
        ...item,
        id: genId('a'),
        start: roundTime(playhead),
        in: roundTime(item.in + offset),
        fadeIn: 0,
      };
      history.push((prev) => ({
        ...prev,
        audio: prev.audio.flatMap((a) => (a.id === item.id ? [left, right] : [a])),
      }));
      setSelection({ type: 'audio', id: right.id });
    }
  }, [selection, project, playhead, mediaMap, history, showToast]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection) return;
    if (selection.type === 'clip') {
      history.push((prev) => ({ ...prev, clips: prev.clips.filter((c) => c.id !== selection.id) }));
    } else if (selection.type === 'audio') {
      history.push((prev) => ({ ...prev, audio: prev.audio.filter((a) => a.id !== selection.id) }));
    } else if (selection.type === 'title') {
      history.push((prev) => ({ ...prev, titles: prev.titles.filter((t) => t.id !== selection.id) }));
    }
    setSelection(null);
  }, [selection, history]);

  const handleZoomFit = useCallback(() => {
    const dur = Math.max(10, totalDuration + 2);
    const target = Math.max(15, Math.min(200, (window.innerWidth - 140) / dur));
    setPxPerSec(Math.round(target));
  }, [totalDuration]);

  const handleCreateNewProject = async () => {
    await persistNow();
    try {
      const created = await createProject({
        name: `Project ${projects.length + 1}`,
        width: 1920,
        height: 1080,
        fps: 30,
        clips: [],
        audio: [],
        titles: [],
      });
      setProjects((list) => [...list, created]);
      openProject(created);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 's' || e.key === 'S' || e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleSplitSelected();
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        handleAddTitle();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === ',') {
        e.preventDefault();
        setIsPlaying(false);
        setPlayhead((p) => Math.max(0, p - 1 / (project?.fps || 30)));
      } else if (e.key === '.') {
        e.preventDefault();
        setIsPlaying(false);
        setPlayhead((p) => Math.min(totalDuration, p + 1 / (project?.fps || 30)));
      } else if (e.key === 'Home') {
        e.preventDefault();
        setPlayhead(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        setPlayhead(totalDuration);
      } else if (e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleZoomFit();
      } else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        setSnapping((s) => !s);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    history,
    handleSplitSelected,
    handleAddTitle,
    handleDeleteSelected,
    handleZoomFit,
    project?.fps,
    totalDuration,
  ]);

  if (!project) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-[#0d0f12] text-zinc-400 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
        Loading Cutline...
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full w-full bg-[#0d0f12] text-zinc-100 overflow-hidden">
      {/* Top Bar */}
      <header className="flex items-center justify-between h-12 px-3 bg-[#12151b] border-b border-[#222731] shrink-0">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 font-semibold text-sm tracking-tight text-white">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-cyan-400 to-sky-600 flex items-center justify-center text-zinc-950">
              <Film className="w-3.5 h-3.5" />
            </div>
            Cutline
          </div>

          <div className="w-px h-5 bg-[#262c38]" />

          {/* Project switcher */}
          <select
            value={project.id}
            onChange={async (e) => {
              const targetId = e.target.value;
              await persistNow();
              const loaded = await fetchProject(targetId);
              openProject(loaded);
            }}
            className="text-xs bg-[#181c24] border border-[#282f3d] rounded-md px-2 py-1 text-zinc-200 focus:outline-none focus:border-cyan-400 max-w-[160px]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <button
            onClick={handleCreateNewProject}
            title="New project"
            className="p-1.5 rounded-md hover:bg-[#222731] text-zinc-400 hover:text-zinc-100 cursor-pointer"
          >
            <FolderPlus className="w-4 h-4" />
          </button>

          {/* Editable project name */}
          <input
            type="text"
            value={project.name}
            onChange={(e) => history.push((prev) => ({ ...prev, name: e.target.value || 'Untitled' }))}
            className="text-xs font-medium bg-transparent border border-transparent hover:border-[#2a3140] focus:border-cyan-400 rounded px-2 py-1 text-zinc-100 focus:outline-none w-44"
          />

          {/* Save status */}
          <span className="flex items-center gap-1 text-[11px] text-zinc-500">
            {saveState === 'saving' && (
              <>
                <Loader2 className="w-3 h-3 animate-spin text-cyan-400" />
                Saving...
              </>
            )}
            {saveState === 'saved' && (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                Saved
              </>
            )}
            {saveState === 'dirty' && <span>Unsaved changes</span>}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => history.undo()}
            disabled={!history.canUndo}
            title="Undo (Cmd/Ctrl+Z)"
            className="p-1.5 rounded-md hover:bg-[#222731] disabled:opacity-35 text-zinc-300 cursor-pointer disabled:cursor-not-allowed"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            onClick={() => history.redo()}
            disabled={!history.canRedo}
            title="Redo (Cmd/Ctrl+Shift+Z)"
            className="p-1.5 rounded-md hover:bg-[#222731] disabled:opacity-35 text-zinc-300 cursor-pointer disabled:cursor-not-allowed"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowShortcuts(true)}
            title="Keyboard shortcuts"
            className="p-1.5 rounded-md hover:bg-[#222731] text-zinc-400 hover:text-zinc-200 cursor-pointer"
          >
            <Keyboard className="w-4 h-4" />
          </button>

          <button
            onClick={() => setShowExport(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-cyan-500 hover:bg-cyan-400 text-zinc-950 font-semibold text-xs transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export MP4
          </button>
        </div>
      </header>

      {/* Main 3-pane upper workspace */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <div className="w-64 shrink-0 h-full">
          <MediaBin
            media={media}
            uploads={uploads}
            onUploadFiles={handleUploadFiles}
            onAddToTimeline={(item) => handleAddToTimeline(item)}
            onDeleteMedia={handleDeleteMedia}
          />
        </div>

        <div className="flex-1 min-w-0 h-full">
          <PreviewMonitor
            project={project}
            mediaMap={mediaMap}
            playhead={playhead}
            totalDuration={totalDuration}
            isPlaying={isPlaying}
            selection={selection}
            onSelect={setSelection}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeek={(t) => {
              setIsPlaying(false);
              setPlayhead(Math.max(0, t));
            }}
            onUpdateTitle={handleUpdateTitle}
          />
        </div>

        <div className="w-64 shrink-0 h-full">
          <Inspector
            project={project}
            mediaMap={mediaMap}
            selection={selection}
            onUpdateClip={handleUpdateClip}
            onUpdateAudio={handleUpdateAudio}
            onUpdateTitle={handleUpdateTitle}
            onUpdateProjectMeta={(patch) => history.push((prev) => ({ ...prev, ...patch }))}
            onSplitSelected={handleSplitSelected}
            onDeleteSelected={handleDeleteSelected}
            onAddTitle={handleAddTitle}
          />
        </div>
      </div>

      {/* Bottom Timeline */}
      <div className="h-64 shrink-0">
        <Timeline
          project={project}
          mediaMap={mediaMap}
          playhead={playhead}
          totalDuration={totalDuration}
          selection={selection}
          snapping={snapping}
          pxPerSec={pxPerSec}
          onPxPerSecChange={setPxPerSec}
          onToggleSnapping={() => setSnapping((s) => !s)}
          onSelect={setSelection}
          onSeek={(t) => {
            setIsPlaying(false);
            setPlayhead(Math.max(0, t));
          }}
          onUpdateClip={handleUpdateClip}
          onUpdateAudio={handleUpdateAudio}
          onUpdateTitle={handleUpdateTitle}
          onDropMediaAt={(item, time, hint) => handleAddToTimeline(item, time, hint)}
          onSplitSelected={handleSplitSelected}
          onDeleteSelected={handleDeleteSelected}
          onAddTitle={handleAddTitle}
          onZoomFit={handleZoomFit}
        />
      </div>

      {/* Modals */}
      {showExport && (
        <ExportModal
          project={project}
          onSaveBeforeExport={persistNow}
          onClose={() => setShowExport(false)}
        />
      )}
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg bg-[#1d2330] border border-[#323b4e] text-xs text-zinc-100 shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
