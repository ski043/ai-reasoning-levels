import { Film, Loader2, Sparkles, Type } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  createProject,
  deleteMedia,
  deleteProject,
  getProject,
  listMedia,
  listProjects,
  saveProject,
  uploadMedia,
} from './api';
import { ExportModal } from './components/ExportModal';
import { Header, type SaveStatus } from './components/Header';
import { InspectorPanel } from './components/InspectorPanel';
import { MediaPanel, type UploadTask } from './components/MediaPanel';
import { PreviewMonitor } from './components/PreviewMonitor';
import { ProjectSettingsModal } from './components/ProjectSettingsModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Timeline } from './components/Timeline';
import { TitlesPanel } from './components/TitlesPanel';
import { TransitionsPanel } from './components/TransitionsPanel';
import { PreviewEngine } from './engine/previewEngine';
import type {
  AudioClip,
  Clip,
  ClipTransition,
  MediaItem,
  OverlayClip,
  Project,
  Selection,
  TimelineTool,
  TitleItem,
} from './types';
import {
  createAudioFromMedia,
  createClipFromMedia,
  createOverlayFromMedia,
  getAudioDuration,
  getClipDuration,
  getNextAppendTime,
  getProjectDuration,
  resolveNonOverlappingStart,
  roundTime,
  type TitlePreset,
  uid,
} from './utils/timeline';

type SidebarTab = 'media' | 'titles' | 'transitions';

const MAX_HISTORY = 100;

export default function App() {
  const [loading, setLoading] = useState(true);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [project, setProject] = useState<Project | null>(null);

  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const dragSnapshotRef = useRef<Project | null>(null);

  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const dirtyRef = useRef(false);
  const savingRef = useRef(false);
  const projectRef = useRef<Project | null>(null);
  projectRef.current = project;

  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('media');
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const [toast, setToast] = useState<{ msg: string; kind: 'info' | 'error' } | null>(null);

  const [selection, setSelection] = useState<Selection>(null);
  const [tool, setTool] = useState<TimelineTool>('select');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [mutedTracks, setMutedTracks] = useState<{ video: boolean; overlay: boolean; audio: Set<number> }>({
    video: false,
    overlay: false,
    audio: new Set(),
  });

  const [currentTime, setCurrentTime] = useState(0);
  const currentTimeRef = useRef(0);
  currentTimeRef.current = currentTime;

  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  isPlayingRef.current = isPlaying;

  const [showExport, setShowExport] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<PreviewEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PreviewEngine();
  }

  const showToast = useCallback((msg: string, kind: 'info' | 'error' = 'info') => {
    setToast({ msg, kind });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const mediaById = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);
  const duration = useMemo(() => (project ? getProjectDuration(project) : 0), [project]);

  const syncUrlProject = (id: string) => {
    const url = new URL(window.location.href);
    url.searchParams.set('project', id);
    window.history.replaceState(null, '', url.toString());
  };

  // Initial load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [mList, pList] = await Promise.all([listMedia(), listProjects()]);
        if (cancelled) return;
        setMedia(mList);

        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get('project');
        let active: Project | null = null;

        if (requestedId) {
          active = pList.find((p) => p.id === requestedId) ?? null;
          if (!active) {
            try {
              active = await getProject(requestedId);
            } catch {
              active = null;
            }
          }
        }

        if (!active && pList.length > 0) {
          active = pList[pList.length - 1];
        }

        if (!active) {
          active = await createProject({
            name: 'Untitled video',
            width: 1920,
            height: 1080,
            fps: 30,
            clips: [],
            audio: [],
            titles: [],
            overlayClips: [],
            markers: [],
          });
          setProjects([active]);
        } else {
          setProjects(pList.some((p) => p.id === active!.id) ? pList : [...pList, active]);
        }

        if (!cancelled) {
          setProject(active);
          syncUrlProject(active.id);
          setLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to load workspace', 'error');
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Flush autosave
  const flushSave = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current || !projectRef.current) return true;
    if (savingRef.current) return true;
    savingRef.current = true;
    setSaveStatus('saving');
    setSaveError(null);

    try {
      while (dirtyRef.current && projectRef.current) {
        const snapshot = projectRef.current;
        dirtyRef.current = false;
        const saved = await saveProject(snapshot);
        setProject((curr) => {
          if (!curr || curr.id !== saved.id) return curr;
          // Preserve any newer edits made while save was in-flight, just bump version
          return { ...curr, version: saved.version };
        });
        setProjects((list) => list.map((p) => (p.id === saved.id ? saved : p)));
      }
      setSaveStatus('saved');
      return true;
    } catch (err) {
      dirtyRef.current = true;
      if (err instanceof ApiError && err.status === 409) {
        setSaveStatus('conflict');
        setSaveError('Project was modified in another tab or request.');
      } else {
        setSaveStatus('error');
        setSaveError(err instanceof Error ? err.message : 'Save failed');
      }
      return false;
    } finally {
      savingRef.current = false;
    }
  }, []);

  // Debounced autosave trigger
  const saveTimerRef = useRef<number | null>(null);
  const scheduleSave = useCallback(() => {
    dirtyRef.current = true;
    setSaveStatus('unsaved');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void flushSave();
    }, 450);
  }, [flushSave]);

  // Warn on page unload if unsaved
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Mutate project with optional undo snapshot
  const mutateProject = useCallback(
    (updater: (prev: Project) => Project, recordUndo = true) => {
      setProject((prev) => {
        if (!prev) return prev;
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordUndo) {
          setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), prev]);
          setFuture([]);
        }
        return next;
      });
      scheduleSave();
    },
    [scheduleSave]
  );

  const beginDrag = useCallback(() => {
    if (projectRef.current) {
      dragSnapshotRef.current = structuredClone(projectRef.current);
    }
  }, []);

  const endDrag = useCallback(() => {
    if (dragSnapshotRef.current) {
      const snap = dragSnapshotRef.current;
      dragSnapshotRef.current = null;
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), snap]);
      setFuture([]);
    }
  }, []);

  const handleUndo = useCallback(() => {
    setPast((p) => {
      if (p.length === 0 || !projectRef.current) return p;
      const previous = p[p.length - 1];
      const current = projectRef.current;
      setFuture((f) => [current, ...f.slice(0, MAX_HISTORY - 1)]);
      setProject({ ...previous, version: current.version });
      scheduleSave();
      return p.slice(0, -1);
    });
  }, [scheduleSave]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0 || !projectRef.current) return f;
      const next = f[0];
      const current = projectRef.current;
      setPast((p) => [...p.slice(-(MAX_HISTORY - 1)), current]);
      setProject({ ...next, version: current.version });
      scheduleSave();
      return f.slice(1);
    });
  }, [scheduleSave]);

  // Render preview frame helper
  const renderNow = useCallback(
    (timeOverride?: number) => {
      const canvas = canvasRef.current;
      const proj = projectRef.current;
      if (!canvas || !proj || !engineRef.current) return;
      const t = timeOverride ?? currentTimeRef.current;
      engineRef.current.renderFrame(
        canvas,
        proj,
        mediaById,
        t,
        isPlayingRef.current,
        selection?.kind === 'title' ? selection.id : null,
        mutedTracks
      );
    },
    [mediaById, selection, mutedTracks]
  );

  useEffect(() => {
    engineRef.current?.setOnFrameReady(() => renderNow());
  }, [renderNow]);

  // Re-render canvas when project, selection, time, or mute changes
  useEffect(() => {
    renderNow();
  }, [project, currentTime, selection, mutedTracks, mediaById, renderNow]);

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying) {
      engineRef.current?.pauseAll();
      return;
    }
    engineRef.current?.resumeAudio();
    let raf = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const nextTime = currentTimeRef.current + dt;
      const maxDur = projectRef.current ? getProjectDuration(projectRef.current) : 0;

      if (maxDur > 0 && nextTime >= maxDur) {
        setCurrentTime(maxDur);
        currentTimeRef.current = maxDur;
        setIsPlaying(false);
        engineRef.current?.pauseAll();
        renderNow(maxDur);
        return;
      }

      currentTimeRef.current = nextTime;
      setCurrentTime(nextTime);
      renderNow(nextTime);
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, renderNow]);

  const handleTogglePlay = useCallback(() => {
    setIsPlaying((playing) => {
      if (!playing) {
        engineRef.current?.resumeAudio();
        if (duration > 0 && currentTimeRef.current >= duration - 0.05) {
          setCurrentTime(0);
          currentTimeRef.current = 0;
        }
      }
      return !playing;
    });
  }, [duration]);

  const handleSeek = useCallback((t: number) => {
    const clamped = Math.max(0, t);
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
  }, []);

  // Upload files
  const handleUploadFiles = useCallback(
    async (files: FileList | File[]) => {
      const arr = Array.from(files);
      for (const file of arr) {
        const taskId = uid('up');
        setUploads((u) => [...u, { id: taskId, name: file.name, progress: 0 }]);
        try {
          const item = await uploadMedia(file, (pct) => {
            setUploads((u) => u.map((x) => (x.id === taskId ? { ...x, progress: pct } : x)));
          });
          setMedia((prev) => [...prev, item]);
          setUploads((u) => u.filter((x) => x.id !== taskId));
          showToast(`Imported ${item.name}`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Upload failed';
          setUploads((u) => u.map((x) => (x.id === taskId ? { ...x, error: msg } : x)));
          showToast(`${file.name}: ${msg}`, 'error');
          setTimeout(() => {
            setUploads((u) => u.filter((x) => x.id !== taskId));
          }, 4000);
        }
      }
    },
    [showToast]
  );

  const handleDeleteMedia = useCallback(
    async (id: string) => {
      try {
        await deleteMedia(id);
        setMedia((prev) => prev.filter((m) => m.id !== id));
        showToast('Media deleted');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Could not delete media', 'error');
      }
    },
    [showToast]
  );

  // Add media to timeline
  const handleAddToTimeline = useCallback(
    (item: MediaItem) => {
      if (item.type === 'audio') {
        const aud = createAudioFromMedia(item, currentTimeRef.current, 0);
        mutateProject((p) => ({ ...p, audio: [...p.audio, aud] }));
        setSelection({ kind: 'audio', id: aud.id });
      } else {
        mutateProject((p) => {
          const start = getNextAppendTime(p.clips);
          const clip = createClipFromMedia(item, start);
          setSelection({ kind: 'clip', id: clip.id });
          return { ...p, clips: [...p.clips, clip] };
        });
      }
    },
    [mutateProject]
  );

  const handleAddAsOverlay = useCallback(
    (item: MediaItem) => {
      if (item.type === 'audio') return;
      const ov = createOverlayFromMedia(item, currentTimeRef.current);
      mutateProject((p) => ({ ...p, overlayClips: [...(p.overlayClips ?? []), ov] }));
      setSelection({ kind: 'overlay', id: ov.id });
    },
    [mutateProject]
  );

  const handleAddAsAudio = useCallback(
    (item: MediaItem) => {
      if (!item.hasAudio) return;
      const aud = createAudioFromMedia(item, currentTimeRef.current, 0);
      mutateProject((p) => ({ ...p, audio: [...p.audio, aud] }));
      setSelection({ kind: 'audio', id: aud.id });
    },
    [mutateProject]
  );

  const handleDropMediaOnTrack = useCallback(
    (mediaId: string, track: 'video' | 'overlay' | 'audio0' | 'audio1', time: number) => {
      const item = mediaById.get(mediaId);
      if (!item) return;

      if (track === 'video' && (item.type === 'video' || item.type === 'image')) {
        mutateProject((p) => {
          const draft = createClipFromMedia(item, time);
          const safeStart = resolveNonOverlappingStart(p.clips, draft.id, getClipDuration(draft), time);
          const clip = { ...draft, start: safeStart };
          setSelection({ kind: 'clip', id: clip.id });
          return { ...p, clips: [...p.clips, clip] };
        });
      } else if (track === 'overlay' && (item.type === 'video' || item.type === 'image')) {
        const ov = createOverlayFromMedia(item, time);
        mutateProject((p) => ({ ...p, overlayClips: [...(p.overlayClips ?? []), ov] }));
        setSelection({ kind: 'overlay', id: ov.id });
      } else if ((track === 'audio0' || track === 'audio1') && item.hasAudio) {
        const aud = createAudioFromMedia(item, time, track === 'audio1' ? 1 : 0);
        mutateProject((p) => ({ ...p, audio: [...p.audio, aud] }));
        setSelection({ kind: 'audio', id: aud.id });
      } else {
        handleAddToTimeline(item);
      }
    },
    [mediaById, mutateProject, handleAddToTimeline]
  );

  // Add Title preset
  const handleAddTitlePreset = useCallback(
    (preset: TitlePreset) => {
      const start = roundTime(currentTimeRef.current);
      const title: TitleItem = {
        ...preset.template,
        id: uid('t'),
        start,
        end: roundTime(start + 3),
      };
      mutateProject((p) => ({ ...p, titles: [...p.titles, title] }));
      setSelection({ kind: 'title', id: title.id });
    },
    [mutateProject]
  );

  // Item updates
  const updateClip = useCallback(
    (id: string, patch: Partial<Clip>, recordUndo = true) => {
      mutateProject(
        (p) => ({
          ...p,
          clips: p.clips.map((c) => (c.id === id ? { ...c, ...patch } : c)),
        }),
        recordUndo
      );
    },
    [mutateProject]
  );

  const updateOverlay = useCallback(
    (id: string, patch: Partial<OverlayClip>, recordUndo = true) => {
      mutateProject(
        (p) => ({
          ...p,
          overlayClips: (p.overlayClips ?? []).map((o) => (o.id === id ? { ...o, ...patch } : o)),
        }),
        recordUndo
      );
    },
    [mutateProject]
  );

  const updateAudio = useCallback(
    (id: string, patch: Partial<AudioClip>, recordUndo = true) => {
      mutateProject(
        (p) => ({
          ...p,
          audio: p.audio.map((a) => (a.id === id ? { ...a, ...patch } : a)),
        }),
        recordUndo
      );
    },
    [mutateProject]
  );

  const updateTitle = useCallback(
    (id: string, patch: Partial<TitleItem>, recordUndo = true) => {
      mutateProject(
        (p) => ({
          ...p,
          titles: p.titles.map((t) => (t.id === id ? { ...t, ...patch } : t)),
        }),
        recordUndo
      );
    },
    [mutateProject]
  );

  // Split at time
  const handleSplitAt = useCallback(
    (time: number, target?: Selection) => {
      const sel = target ?? selection;
      const proj = projectRef.current;
      if (!proj) return;

      const splitClip = (c: Clip) => {
        const speed = c.speed ?? 1;
        const dur = getClipDuration(c);
        if (time <= c.start + 0.06 || time >= c.start + dur - 0.06) return false;
        const media = mediaById.get(c.mediaId);
        const offset = time - c.start;

        let left: Clip;
        let right: Clip;
        if (media?.type === 'image') {
          left = { ...c, out: roundTime(offset), fadeOut: 0 };
          right = {
            ...c,
            id: uid('c'),
            start: roundTime(time),
            in: 0,
            out: roundTime(dur - offset),
            fadeIn: 0,
            transitionIn: null,
          };
        } else {
          const splitSrc = roundTime(c.in + offset * speed);
          left = { ...c, out: splitSrc, fadeOut: 0 };
          right = {
            ...c,
            id: uid('c'),
            start: roundTime(time),
            in: splitSrc,
            fadeIn: 0,
            transitionIn: null,
          };
        }

        mutateProject((p) => ({
          ...p,
          clips: p.clips.flatMap((x) => (x.id === c.id ? [left, right] : [x])),
        }));
        setSelection({ kind: 'clip', id: right.id });
        return true;
      };

      if (sel?.kind === 'clip') {
        const c = proj.clips.find((x) => x.id === sel.id);
        if (c && splitClip(c)) return;
      }

      if (sel?.kind === 'audio') {
        const a = proj.audio.find((x) => x.id === sel.id);
        if (a) {
          const speed = a.speed ?? 1;
          const dur = getAudioDuration(a);
          if (time > a.start + 0.06 && time < a.start + dur - 0.06) {
            const splitSrc = roundTime(a.in + (time - a.start) * speed);
            const left: AudioClip = { ...a, out: splitSrc, fadeOut: 0 };
            const right: AudioClip = { ...a, id: uid('a'), start: roundTime(time), in: splitSrc, fadeIn: 0 };
            mutateProject((p) => ({
              ...p,
              audio: p.audio.flatMap((x) => (x.id === a.id ? [left, right] : [x])),
            }));
            setSelection({ kind: 'audio', id: right.id });
            return;
          }
        }
      }

      if (sel?.kind === 'title') {
        const t = proj.titles.find((x) => x.id === sel.id);
        if (t && time > t.start + 0.1 && time < t.end - 0.1) {
          const left: TitleItem = { ...t, end: roundTime(time), fadeOut: 0 };
          const right: TitleItem = { ...t, id: uid('t'), start: roundTime(time), fadeIn: 0 };
          mutateProject((p) => ({
            ...p,
            titles: p.titles.flatMap((x) => (x.id === t.id ? [left, right] : [x])),
          }));
          setSelection({ kind: 'title', id: right.id });
          return;
        }
      }

      if (sel?.kind === 'overlay') {
        const o = (proj.overlayClips ?? []).find((x) => x.id === sel.id);
        if (o) {
          const dur = o.out - o.in;
          if (time > o.start + 0.06 && time < o.start + dur - 0.06) {
            const offset = time - o.start;
            const media = mediaById.get(o.mediaId);
            const left: OverlayClip =
              media?.type === 'image' ? { ...o, out: roundTime(offset) } : { ...o, out: roundTime(o.in + offset) };
            const right: OverlayClip =
              media?.type === 'image'
                ? { ...o, id: uid('ov'), start: roundTime(time), in: 0, out: roundTime(dur - offset) }
                : { ...o, id: uid('ov'), start: roundTime(time), in: roundTime(o.in + offset) };
            mutateProject((p) => ({
              ...p,
              overlayClips: (p.overlayClips ?? []).flatMap((x) => (x.id === o.id ? [left, right] : [x])),
            }));
            setSelection({ kind: 'overlay', id: right.id });
            return;
          }
        }
      }

      // Fallback: split whatever V1 clip is under the playhead
      const under = proj.clips.find((c) => time > c.start + 0.06 && time < c.start + getClipDuration(c) - 0.06);
      if (under) splitClip(under);
    },
    [selection, mediaById, mutateProject]
  );

  // Delete selected
  const handleDeleteSelected = useCallback(
    (ripple = false) => {
      if (!selection) return;
      if (selection.kind === 'clip') {
        mutateProject((p) => {
          const target = p.clips.find((c) => c.id === selection.id);
          if (!target) return p;
          const dur = getClipDuration(target);
          const rest = p.clips.filter((c) => c.id !== selection.id);
          if (ripple) {
            return {
              ...p,
              clips: rest.map((c) =>
                c.start > target.start ? { ...c, start: roundTime(Math.max(0, c.start - dur)) } : c
              ),
            };
          }
          return { ...p, clips: rest };
        });
      } else if (selection.kind === 'overlay') {
        mutateProject((p) => ({
          ...p,
          overlayClips: (p.overlayClips ?? []).filter((o) => o.id !== selection.id),
        }));
      } else if (selection.kind === 'audio') {
        mutateProject((p) => ({ ...p, audio: p.audio.filter((a) => a.id !== selection.id) }));
      } else if (selection.kind === 'title') {
        mutateProject((p) => ({ ...p, titles: p.titles.filter((t) => t.id !== selection.id) }));
      }
      setSelection(null);
    },
    [selection, mutateProject]
  );

  // Duplicate selected
  const handleDuplicateSelected = useCallback(() => {
    if (!selection || !projectRef.current) return;
    const p = projectRef.current;
    if (selection.kind === 'clip') {
      const c = p.clips.find((x) => x.id === selection.id);
      if (!c) return;
      const dur = getClipDuration(c);
      const safeStart = resolveNonOverlappingStart(p.clips, '__new__', dur, c.start + dur);
      const copy: Clip = { ...c, id: uid('c'), start: safeStart };
      mutateProject((prev) => ({ ...prev, clips: [...prev.clips, copy] }));
      setSelection({ kind: 'clip', id: copy.id });
    } else if (selection.kind === 'audio') {
      const a = p.audio.find((x) => x.id === selection.id);
      if (!a) return;
      const copy: AudioClip = { ...a, id: uid('a'), start: roundTime(a.start + getAudioDuration(a)) };
      mutateProject((prev) => ({ ...prev, audio: [...prev.audio, copy] }));
      setSelection({ kind: 'audio', id: copy.id });
    } else if (selection.kind === 'title') {
      const t = p.titles.find((x) => x.id === selection.id);
      if (!t) return;
      const dur = t.end - t.start;
      const copy: TitleItem = { ...t, id: uid('t'), start: roundTime(t.end), end: roundTime(t.end + dur) };
      mutateProject((prev) => ({ ...prev, titles: [...prev.titles, copy] }));
      setSelection({ kind: 'title', id: copy.id });
    }
  }, [selection, mutateProject]);

  // Markers
  const handleAddMarker = useCallback(() => {
    const t = roundTime(currentTimeRef.current);
    mutateProject((p) => ({
      ...p,
      markers: [
        ...(p.markers ?? []),
        { id: uid('m'), time: t, label: `M${(p.markers?.length ?? 0) + 1}`, color: '#f59e0b' },
      ],
    }));
  }, [mutateProject]);

  const handleDeleteMarker = useCallback(
    (id: string) => {
      mutateProject((p) => ({ ...p, markers: (p.markers ?? []).filter((m) => m.id !== id) }));
    },
    [mutateProject]
  );

  // Project management
  const handleSelectProject = async (id: string) => {
    await flushSave();
    setIsPlaying(false);
    engineRef.current?.disposeAll();
    try {
      const loaded = await getProject(id);
      setProject(loaded);
      setPast([]);
      setFuture([]);
      setSelection(null);
      setCurrentTime(0);
      syncUrlProject(loaded.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to open project', 'error');
    }
  };

  const handleCreateProject = async () => {
    await flushSave();
    setIsPlaying(false);
    engineRef.current?.disposeAll();
    try {
      const created = await createProject({
        name: `Project ${projects.length + 1}`,
        width: 1920,
        height: 1080,
        fps: 30,
        clips: [],
        audio: [],
        titles: [],
        overlayClips: [],
        markers: [],
      });
      setProjects((prev) => [...prev, created]);
      setProject(created);
      setPast([]);
      setFuture([]);
      setSelection(null);
      setCurrentTime(0);
      syncUrlProject(created.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to create project', 'error');
    }
  };

  const handleDeleteProject = async (id: string) => {
    try {
      await deleteProject(id);
      const remaining = projects.filter((p) => p.id !== id);
      setProjects(remaining);
      if (project?.id === id && remaining.length > 0) {
        await handleSelectProject(remaining[0].id);
      }
      showToast('Project deleted');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete project', 'error');
    }
  };

  const handleReloadProject = async () => {
    if (!project) return;
    try {
      const fresh = await getProject(project.id);
      dirtyRef.current = false;
      setProject(fresh);
      setSaveStatus('saved');
      setSaveError(null);
      showToast('Reloaded latest project version');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Reload failed', 'error');
    }
  };

  // Global Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;

      const mod = e.metaKey || e.ctrlKey;
      const fps = projectRef.current?.fps || 30;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSelected();
        return;
      }
      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        setShowExport(true);
        return;
      }

      if (e.key === ' ' || e.key.toLowerCase() === 'k') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSeek(currentTimeRef.current - (e.shiftKey ? 1 : 1 / fps));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSeek(currentTimeRef.current + (e.shiftKey ? 1 : 1 / fps));
      } else if (e.key === 'Home') {
        e.preventDefault();
        handleSeek(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        handleSeek(duration);
      } else if (e.key.toLowerCase() === 'v') {
        setTool('select');
      } else if (e.key.toLowerCase() === 'b') {
        setTool('blade');
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSplitAt(currentTimeRef.current);
      } else if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        handleDeleteSelected(e.shiftKey);
      } else if (e.key.toLowerCase() === 'n') {
        setSnapEnabled((s) => !s);
      } else if (e.key.toLowerCase() === 'm') {
        handleAddMarker();
      } else if (e.key === '?') {
        setShowShortcuts((s) => !s);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    duration,
    handleUndo,
    handleRedo,
    handleDuplicateSelected,
    handleTogglePlay,
    handleSeek,
    handleSplitAt,
    handleDeleteSelected,
    handleAddMarker,
  ]);

  if (loading || !project) {
    return (
      <div className="h-screen w-screen bg-[#0c0d10] flex items-center justify-center text-[#9aa3b8] gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
        <span>Loading Cutline…</span>
      </div>
    );
  }

  const selectedClip =
    selection?.kind === 'clip' ? project.clips.find((c) => c.id === selection.id) ?? null : null;

  return (
    <div
      className="h-screen w-screen flex flex-col bg-[#0c0d10] text-[#e8eaef] overflow-hidden"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault();
          void handleUploadFiles(e.dataTransfer.files);
        }
      }}
    >
      <Header
        project={project}
        projects={projects}
        saveStatus={saveStatus}
        saveError={saveError}
        canUndo={past.length > 0}
        canRedo={future.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onRenameProject={(name) => mutateProject((p) => ({ ...p, name }))}
        onSelectProject={(id) => void handleSelectProject(id)}
        onCreateProject={() => void handleCreateProject()}
        onDeleteProject={(id) => void handleDeleteProject(id)}
        onOpenSettings={() => setShowSettings(true)}
        onOpenExport={() => setShowExport(true)}
        onOpenShortcuts={() => setShowShortcuts(true)}
        onReloadProject={() => void handleReloadProject()}
      />

      {/* Main Middle Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Sidebar */}
        <aside className="w-[292px] bg-[#13151a] border-r border-[#232733] flex flex-col shrink-0 overflow-hidden">
          <div className="h-9 border-b border-[#232733] flex shrink-0">
            {(
              [
                { id: 'media', label: 'Media', icon: Film },
                { id: 'titles', label: 'Titles', icon: Type },
                { id: 'transitions', label: 'Transitions', icon: Sparkles },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                onClick={() => setSidebarTab(id)}
                className={`flex-1 flex items-center justify-center gap-1.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  sidebarTab === id
                    ? 'border-blue-500 text-white bg-[#181b23]'
                    : 'border-transparent text-[#8b93a7] hover:text-[#d5d9e2]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            {sidebarTab === 'media' && (
              <MediaPanel
                media={media}
                uploads={uploads}
                onUploadFiles={(files) => void handleUploadFiles(files)}
                onAddToTimeline={handleAddToTimeline}
                onAddAsOverlay={handleAddAsOverlay}
                onAddAsAudio={handleAddAsAudio}
                onDeleteMedia={(id) => void handleDeleteMedia(id)}
              />
            )}
            {sidebarTab === 'titles' && (
              <TitlesPanel
                titles={project.titles}
                fps={project.fps}
                selectedTitleId={selection?.kind === 'title' ? selection.id : null}
                onAddTitlePreset={handleAddTitlePreset}
                onSelectTitle={(id, jump) => {
                  setSelection({ kind: 'title', id });
                  if (jump) {
                    const t = project.titles.find((x) => x.id === id);
                    if (t) handleSeek(t.start);
                  }
                }}
              />
            )}
            {sidebarTab === 'transitions' && (
              <TransitionsPanel
                selectedClip={selectedClip}
                onApplyTransition={(tr: ClipTransition | null) => {
                  if (selectedClip) updateClip(selectedClip.id, { transitionIn: tr });
                }}
              />
            )}
          </div>
        </aside>

        {/* Center Preview Monitor */}
        <PreviewMonitor
          project={project}
          currentTime={currentTime}
          duration={duration}
          isPlaying={isPlaying}
          selection={selection}
          engine={engineRef.current}
          canvasRef={canvasRef}
          onTogglePlay={handleTogglePlay}
          onSeek={handleSeek}
          onSelect={setSelection}
          onUpdateTitle={updateTitle}
          onBeginDrag={beginDrag}
          onEndDrag={endDrag}
        />

        {/* Right Inspector Panel */}
        <aside className="w-[292px] bg-[#13151a] border-l border-[#232733] shrink-0 overflow-hidden">
          <InspectorPanel
            project={project}
            selection={selection}
            mediaById={mediaById}
            onUpdateClip={(id, patch) => updateClip(id, patch, true)}
            onUpdateOverlay={(id, patch) => updateOverlay(id, patch, true)}
            onUpdateAudio={(id, patch) => updateAudio(id, patch, true)}
            onUpdateTitle={(id, patch) => updateTitle(id, patch, true)}
            onDeleteSelected={() => handleDeleteSelected(false)}
          />
        </aside>
      </div>

      {/* Bottom Pro Multi-Track Timeline */}
      <Timeline
        project={project}
        mediaById={mediaById}
        currentTime={currentTime}
        duration={duration}
        selection={selection}
        tool={tool}
        snapEnabled={snapEnabled}
        mutedTracks={mutedTracks}
        onSeek={handleSeek}
        onSelect={setSelection}
        onSetTool={setTool}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onToggleMuteTrack={(track) => {
          setMutedTracks((prev) => {
            if (track === 'video') return { ...prev, video: !prev.video };
            if (track === 'overlay') return { ...prev, overlay: !prev.overlay };
            const nextAudio = new Set(prev.audio);
            if (nextAudio.has(track.audio)) nextAudio.delete(track.audio);
            else nextAudio.add(track.audio);
            return { ...prev, audio: nextAudio };
          });
        }}
        onUpdateClip={updateClip}
        onUpdateOverlay={updateOverlay}
        onUpdateAudio={updateAudio}
        onUpdateTitle={updateTitle}
        onSplitAt={handleSplitAt}
        onDeleteSelected={handleDeleteSelected}
        onDuplicateSelected={handleDuplicateSelected}
        onAddMarker={handleAddMarker}
        onDeleteMarker={handleDeleteMarker}
        onDropMediaOnTrack={handleDropMediaOnTrack}
        onUploadFiles={(files) => void handleUploadFiles(files)}
        onBeginDrag={beginDrag}
        onEndDrag={endDrag}
      />

      {/* Modals */}
      {showExport && (
        <ExportModal
          project={project}
          onFlushSave={flushSave}
          onClose={() => setShowExport(false)}
        />
      )}
      {showSettings && (
        <ProjectSettingsModal
          project={project}
          onSave={(patch) => mutateProject((p) => ({ ...p, ...patch }))}
          onClose={() => setShowSettings(false)}
        />
      )}
      {showShortcuts && <ShortcutsModal onClose={() => setShowShortcuts(false)} />}

      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-6 right-6 z-50 px-3.5 py-2 rounded-lg text-xs font-medium shadow-xl border ${
            toast.kind === 'error'
              ? 'bg-red-950/95 border-red-500/50 text-red-200'
              : 'bg-[#1a1e28]/95 border-[#323848] text-white'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}
