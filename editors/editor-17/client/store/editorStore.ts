import { create } from 'zustand';
import { COLOR_PRESETS } from '../../shared/colorPresets.ts';
import {
  getClipEnd,
  getClipSpeed,
  getClipTimelineDuration,
  getProjectDuration,
  roundTime,
} from '../../shared/time.ts';
import { TITLE_PRESETS } from '../../shared/titlePresets.ts';
import type {
  AudioClipItem,
  ClipItem,
  ExportJob,
  FilmstripMeta,
  MediaItem,
  OverlayClipItem,
  Project,
  ProjectData,
  TimelineMarker,
  TitleItem,
  TrackState,
  TransitionSpec,
  WaveformData,
} from '../../shared/types.ts';
import * as api from '../api.ts';
import { playbackClock } from './playbackClock.ts';

export type SelectionTarget =
  | { kind: 'clip'; id: string }
  | { kind: 'overlay'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'title'; id: string }
  | null;

export type TimelineTool = 'select' | 'blade';
export type LeftTab = 'media' | 'titles' | 'transitions' | 'color' | 'chapters';
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';

export interface UploadTask {
  id: string;
  name: string;
  progress: number;
  status: 'uploading' | 'processing' | 'done' | 'error';
  error?: string;
}

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'error';
  text: string;
}

interface HistoryEntry {
  label: string;
  project: Project;
}

type ClipboardItem =
  | { kind: 'clip'; item: ClipItem }
  | { kind: 'overlay'; item: OverlayClipItem }
  | { kind: 'audio'; item: AudioClipItem }
  | { kind: 'title'; item: TitleItem };

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

function syncUrlProjectId(projectId: string): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.get('project') !== projectId) {
      url.searchParams.set('project', projectId);
      window.history.replaceState({}, '', url.toString());
    }
  } catch {
    // ignore in non-browser contexts
  }
}

/**
 * Resolves a non-overlapping start time on V1 for `movingId` of duration `dur`
 * near `desiredStart`. Prefers placing cleanly right at `desiredStart` if open,
 * otherwise snaps right before/after the nearest blocking clip or appends at end.
 */
export function resolveNonOverlappingStart(
  clips: ClipItem[],
  movingId: string | null,
  desiredStart: number,
  dur: number
): number {
  const others = clips
    .filter((c) => c.id !== movingId)
    .map((c) => ({ start: c.start, end: getClipEnd(c) }))
    .sort((a, b) => a.start - b.start);

  const clampedDesired = Math.max(0, roundTime(desiredStart));
  const fits = (s: number) => {
    if (s < 0) return false;
    const e = s + dur;
    for (const o of others) {
      if (s < o.end - 1e-4 && e > o.start + 1e-4) return false;
    }
    return true;
  };

  if (fits(clampedDesired)) return clampedDesired;

  // Try snapping adjacent to each obstacle (right after or right before)
  const candidates: number[] = [0];
  for (const o of others) {
    candidates.push(roundTime(o.end));
    if (o.start - dur >= 0) {
      candidates.push(roundTime(o.start - dur));
    }
  }

  let best: number | null = null;
  let bestDist = Infinity;
  for (const c of candidates) {
    if (!fits(c)) continue;
    const dist = Math.abs(c - clampedDesired);
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }

  if (best !== null) return best;
  const maxEnd = others.reduce((acc, o) => Math.max(acc, o.end), 0);
  return roundTime(maxEnd);
}

/**
 * Reorders V1 clips cleanly when dropping a clip at a new horizontal position:
 * tries exact non-overlapping fit first; if dropped onto another clip, inserts at that order
 * and pushes overlapping clips to the right so reordering feels effortless like FCP/CapCut.
 */
export function placeOrReorderV1Clips(
  clips: ClipItem[],
  movingClip: ClipItem,
  desiredStart: number
): ClipItem[] {
  const dur = getClipTimelineDuration(movingClip);
  const clampedStart = Math.max(0, roundTime(desiredStart));
  const others = clips.filter((c) => c.id !== movingClip.id).sort((a, b) => a.start - b.start);

  // If desiredStart fits cleanly without colliding, place it directly there (preserves gaps!)
  const collides = others.some((o) => {
    const oEnd = getClipEnd(o);
    return clampedStart < oEnd - 1e-4 && clampedStart + dur > o.start + 1e-4;
  });

  if (!collides) {
    return [...others, { ...movingClip, start: clampedStart }].sort((a, b) => a.start - b.start);
  }

  // Otherwise insert before the first clip whose midpoint is past desiredStart, and resolve overlaps cleanly
  const movedMid = clampedStart + dur / 2;
  const ordered: ClipItem[] = [];
  let inserted = false;
  for (const o of others) {
    const oMid = o.start + getClipTimelineDuration(o) / 2;
    if (!inserted && movedMid < oMid) {
      ordered.push({ ...movingClip, start: clampedStart });
      inserted = true;
    }
    ordered.push({ ...o });
  }
  if (!inserted) {
    ordered.push({ ...movingClip, start: clampedStart });
  }

  // Ensure strictly non-overlapping left-to-right from 0
  let cursor = 0;
  for (let i = 0; i < ordered.length; i++) {
    const item = ordered[i];
    const start = Math.max(cursor, i === 0 ? Math.max(0, item.start) : item.start);
    ordered[i] = { ...item, start: roundTime(start) };
    cursor = roundTime(start + getClipTimelineDuration(item));
  }
  return ordered;
}

function findOpenTrackLane<T extends { start: number; track?: number }>(
  items: T[],
  getEnd: (item: T) => number,
  start: number,
  end: number,
  preferredTrack = 0
): number {
  for (let lane = preferredTrack; lane < preferredTrack + 12; lane++) {
    const clash = items.some((it) => {
      if ((it.track ?? 0) !== lane) return false;
      const itEnd = getEnd(it);
      return start < itEnd - 1e-4 && end > it.start + 1e-4;
    });
    if (!clash) return lane;
  }
  return preferredTrack;
}

export interface EditorState {
  loading: boolean;
  initError: string | null;

  media: MediaItem[];
  mediaById: Map<string, MediaItem>;
  waveforms: Record<string, WaveformData>;
  filmstrips: Record<string, FilmstripMeta>;
  uploads: UploadTask[];

  projects: Project[];
  project: Project | null;
  saveStatus: SaveStatus;
  saveError: string | null;

  exports: ExportJob[];
  exportModalOpen: boolean;
  shortcutsModalOpen: boolean;

  selection: SelectionTarget;
  tool: TimelineTool;
  leftTab: LeftTab;
  snapping: boolean;
  rippleMode: boolean;
  showSafeGuides: boolean;
  zoomPxPerSec: number;
  clipboard: ClipboardItem | null;

  undoStack: HistoryEntry[];
  redoStack: HistoryEntry[];
  gestureBaseline: { label: string; project: Project } | null;

  toasts: ToastMessage[];

  // Lifecycle & persistence
  init: () => Promise<void>;
  openProject: (projectId: string) => Promise<void>;
  createNewProject: (opts: { name: string; width: number; height: number; fps: number }) => Promise<void>;
  duplicateCurrentProject: () => Promise<void>;
  deleteProjectById: (projectId: string) => Promise<void>;
  flushSaveNow: (keepalive?: boolean) => Promise<void>;
  reloadCurrentProject: () => Promise<void>;
  forceOverwriteConflict: () => Promise<void>;

  // Media
  uploadFiles: (files: FileList | File[]) => Promise<MediaItem[]>;
  deleteMediaItem: (mediaId: string) => Promise<void>;
  ensureWaveform: (mediaId: string) => void;
  ensureFilmstrip: (mediaId: string) => void;

  // UI controls
  setSelection: (sel: SelectionTarget) => void;
  setTool: (tool: TimelineTool) => void;
  setLeftTab: (tab: LeftTab) => void;
  setSnapping: (v: boolean) => void;
  setRippleMode: (v: boolean) => void;
  setShowSafeGuides: (v: boolean) => void;
  setZoomPxPerSec: (px: number) => void;
  setExportModalOpen: (open: boolean) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  addToast: (kind: ToastMessage['kind'], text: string) => void;
  dismissToast: (id: string) => void;

  // History & mutations
  commitEdit: (label: string, mutator: (p: Project) => void) => void;
  beginGesture: (label: string) => void;
  mutateGesture: (mutator: (p: Project) => void) => void;
  endGesture: () => void;
  undo: () => void;
  redo: () => void;

  // High-level NLE actions
  addMediaToTimeline: (
    mediaId: string,
    target: 'v1' | 'v2' | 'audio',
    atTime?: number,
    trackLane?: number
  ) => void;
  addTitleFromPreset: (presetId: string, atTime?: number) => void;
  updateClip: (id: string, patch: Partial<ClipItem>, live?: boolean, label?: string) => void;
  updateOverlay: (id: string, patch: Partial<OverlayClipItem>, live?: boolean, label?: string) => void;
  updateAudio: (id: string, patch: Partial<AudioClipItem>, live?: boolean, label?: string) => void;
  updateTitle: (id: string, patch: Partial<TitleItem>, live?: boolean, label?: string) => void;
  updateProjectMeta: (patch: Partial<Pick<Project, 'name' | 'width' | 'height' | 'fps'>>) => void;
  updateTrackState: (trackKey: string, patch: Partial<TrackState>) => void;

  splitAtTime: (time: number, explicitTarget?: SelectionTarget) => boolean;
  deleteSelected: (ripple?: boolean) => void;
  duplicateSelected: () => void;
  copySelected: () => void;
  pasteAtTime: (time: number) => void;
  detachAudioFromClip: (clipId: string) => void;
  applyTransitionToClip: (clipId: string, transition: TransitionSpec | null) => void;
  applyColorPresetToSelected: (presetId: string) => void;

  addMarker: (time: number, label?: string, color?: string) => void;
  updateMarker: (id: string, patch: Partial<TimelineMarker>) => void;
  deleteMarker: (id: string) => void;

  // Exports
  refreshExports: () => Promise<void>;
  triggerExport: () => Promise<ExportJob | null>;
  cancelExportJob: (exportId: string) => Promise<void>;
}

// Module-level timers & single-flight save coordination
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveInFlight = false;
let saveNeededAgain = false;
let exportPollTimer: ReturnType<typeof setInterval> | null = null;
const loadingWaveforms = new Set<string>();
const loadingFilmstrips = new Set<string>();

function syncClockBounds(project: Project | null): void {
  if (!project) return;
  playbackClock.setTimelineBounds(getProjectDuration(project), project.fps);
}

export const useEditorStore = create<EditorState>((set, get) => {
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    set({ saveStatus: 'dirty', saveError: null });
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void get().flushSaveNow(false);
    }, 350);
  };

  const ensureExportPolling = () => {
    const jobs = get().exports;
    const hasActive = jobs.some((j) => j.status === 'queued' || j.status === 'running');
    if (hasActive && !exportPollTimer) {
      exportPollTimer = setInterval(() => {
        void get().refreshExports();
      }, 650);
    } else if (!hasActive && exportPollTimer) {
      clearInterval(exportPollTimer);
      exportPollTimer = null;
    }
  };

  return {
    loading: true,
    initError: null,

    media: [],
    mediaById: new Map(),
    waveforms: {},
    filmstrips: {},
    uploads: [],

    projects: [],
    project: null,
    saveStatus: 'saved',
    saveError: null,

    exports: [],
    exportModalOpen: false,
    shortcutsModalOpen: false,

    selection: null,
    tool: 'select',
    leftTab: 'media',
    snapping: true,
    rippleMode: false,
    showSafeGuides: false,
    zoomPxPerSec: 72,
    clipboard: null,

    undoStack: [],
    redoStack: [],
    gestureBaseline: null,

    toasts: [],

    addToast: (kind, text) => {
      const id = uid('toast');
      set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text }] }));
      setTimeout(() => {
        get().dismissToast(id);
      }, 4200);
    },

    dismissToast: (id) => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    init: async () => {
      set({ loading: true, initError: null });
      try {
        const [mediaList, projectList] = await Promise.all([api.listMedia(), api.listProjects()]);
        const mediaById = new Map(mediaList.map((m) => [m.id, m]));
        set({ media: mediaList, mediaById, projects: projectList });

        const urlParams = new URLSearchParams(window.location.search);
        const requestedId = urlParams.get('project');

        let activeProject: Project | null = null;
        if (requestedId) {
          try {
            activeProject = await api.getProject(requestedId);
          } catch {
            get().addToast('error', `Project "${requestedId}" not found. Opening workspace.`);
          }
        }

        if (!activeProject) {
          if (projectList.length > 0) {
            activeProject = projectList[projectList.length - 1];
          } else {
            activeProject = await api.createProject({
              name: 'Untitled Video',
              width: 1920,
              height: 1080,
              fps: 30,
              clips: [],
              audio: [],
              titles: [],
              overlays: [],
              markers: [],
            });
            set((s) => ({ projects: [...s.projects, activeProject!] }));
          }
        }

        syncUrlProjectId(activeProject.id);
        syncClockBounds(activeProject);
        set({
          project: activeProject,
          loading: false,
          saveStatus: 'saved',
          undoStack: [],
          redoStack: [],
          selection: null,
        });

        await get().refreshExports();
        // Pre-fetch waveforms & filmstrips for media already in project
        for (const m of mediaList) {
          if (m.hasAudio) get().ensureWaveform(m.id);
          if (m.type === 'video') get().ensureFilmstrip(m.id);
        }
      } catch (err) {
        set({
          loading: false,
          initError: err instanceof Error ? err.message : 'Failed to load editor',
        });
      }
    },

    openProject: async (projectId) => {
      await get().flushSaveNow(false);
      playbackClock.pause();
      try {
        const proj = await api.getProject(projectId);
        syncUrlProjectId(proj.id);
        syncClockBounds(proj);
        playbackClock.seek(0);
        set((s) => ({
          project: proj,
          projects: s.projects.some((p) => p.id === proj.id)
            ? s.projects.map((p) => (p.id === proj.id ? proj : p))
            : [...s.projects, proj],
          undoStack: [],
          redoStack: [],
          selection: null,
          saveStatus: 'saved',
          saveError: null,
        }));
        await get().refreshExports();
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Could not open project');
      }
    },

    createNewProject: async (opts) => {
      await get().flushSaveNow(false);
      playbackClock.pause();
      try {
        const created = await api.createProject({
          name: opts.name.trim() || 'Untitled Video',
          width: opts.width,
          height: opts.height,
          fps: opts.fps,
          clips: [],
          audio: [],
          titles: [],
          overlays: [],
          markers: [],
        });
        syncUrlProjectId(created.id);
        syncClockBounds(created);
        playbackClock.seek(0);
        set((s) => ({
          projects: [...s.projects, created],
          project: created,
          undoStack: [],
          redoStack: [],
          selection: null,
          exports: [],
          saveStatus: 'saved',
          saveError: null,
        }));
        get().addToast('success', `Created "${created.name}"`);
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Failed to create project');
      }
    },

    duplicateCurrentProject: async () => {
      const curr = get().project;
      if (!curr) return;
      await get().flushSaveNow(false);
      try {
        const rawCopy = cloneProject(curr) as unknown as Record<string, unknown>;
        delete rawCopy.id;
        delete rawCopy.version;
        rawCopy.name = `${curr.name} (Copy)`;
        const created = await api.createProject(rawCopy as unknown as ProjectData);
        syncUrlProjectId(created.id);
        syncClockBounds(created);
        set((s) => ({
          projects: [...s.projects, created],
          project: created,
          undoStack: [],
          redoStack: [],
          selection: null,
          exports: [],
          saveStatus: 'saved',
        }));
        get().addToast('success', `Duplicated as "${created.name}"`);
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Failed to duplicate project');
      }
    },

    deleteProjectById: async (projectId) => {
      try {
        await api.deleteProject(projectId);
        const remaining = get().projects.filter((p) => p.id !== projectId);
        set({ projects: remaining });
        if (get().project?.id === projectId) {
          if (remaining.length > 0) {
            await get().openProject(remaining[remaining.length - 1].id);
          } else {
            await get().createNewProject({
              name: 'Untitled Video',
              width: 1920,
              height: 1080,
              fps: 30,
            });
          }
        }
        get().addToast('info', 'Project deleted');
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Failed to delete project');
      }
    },

    flushSaveNow: async (keepalive = false) => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const curr = get().project;
      if (!curr) return;
      if (get().saveStatus === 'saved' && !saveNeededAgain) return;
      if (get().saveStatus === 'conflict') return;

      if (saveInFlight) {
        saveNeededAgain = true;
        return;
      }

      saveInFlight = true;
      saveNeededAgain = false;
      set({ saveStatus: 'saving', saveError: null });

      const payload = cloneProject(curr);

      try {
        const saved = await api.updateProject(payload.id, payload, { keepalive });
        set((s) => {
          if (!s.project || s.project.id !== saved.id) return s;
          // Preserve any newer edits typed while PUT was in flight; advance version cleanly!
          const updatedProj: Project = { ...s.project, version: saved.version };
          const updatedList = s.projects.map((p) => (p.id === saved.id ? saved : p));
          return {
            project: updatedProj,
            projects: updatedList,
            saveStatus: saveNeededAgain ? 'dirty' : 'saved',
            saveError: null,
          };
        });
      } catch (err) {
        if (err instanceof api.ApiError && err.status === 409) {
          set({
            saveStatus: 'conflict',
            saveError: 'This project was modified elsewhere. Reload or overwrite.',
          });
          get().addToast('error', 'Version conflict: project changed in another tab');
        } else {
          const msg = err instanceof Error ? err.message : 'Autosave failed';
          set({ saveStatus: 'error', saveError: msg });
        }
      } finally {
        saveInFlight = false;
        if (saveNeededAgain && get().saveStatus !== 'conflict') {
          saveNeededAgain = false;
          void get().flushSaveNow(false);
        }
      }
    },

    reloadCurrentProject: async () => {
      const curr = get().project;
      if (!curr) return;
      try {
        const fresh = await api.getProject(curr.id);
        syncClockBounds(fresh);
        set((s) => ({
          project: fresh,
          projects: s.projects.map((p) => (p.id === fresh.id ? fresh : p)),
          saveStatus: 'saved',
          saveError: null,
          undoStack: [],
          redoStack: [],
        }));
        get().addToast('info', 'Reloaded latest saved version');
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Reload failed');
      }
    },

    forceOverwriteConflict: async () => {
      const curr = get().project;
      if (!curr) return;
      try {
        const remote = await api.getProject(curr.id);
        const merged: Project = { ...cloneProject(curr), version: remote.version };
        const saved = await api.updateProject(merged.id, merged);
        set((s) => ({
          project: { ...s.project!, version: saved.version },
          projects: s.projects.map((p) => (p.id === saved.id ? saved : p)),
          saveStatus: 'saved',
          saveError: null,
        }));
        get().addToast('success', 'Saved your local edits');
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Could not save');
      }
    },

    uploadFiles: async (fileList) => {
      const files = Array.from(fileList);
      if (files.length === 0) return [];
      const imported: MediaItem[] = [];

      await Promise.all(
        files.map(async (file) => {
          const taskId = uid('up');
          set((s) => ({
            uploads: [
              ...s.uploads,
              { id: taskId, name: file.name, progress: 0, status: 'uploading' },
            ],
          }));

          try {
            const item = await api.uploadMediaFile(file, (frac) => {
              set((s) => ({
                uploads: s.uploads.map((u) =>
                  u.id === taskId
                    ? {
                        ...u,
                        progress: frac,
                        status: frac >= 0.99 ? 'processing' : 'uploading',
                      }
                    : u
                ),
              }));
            });

            imported.push(item);
            set((s) => {
              const nextMedia = [...s.media, item];
              return {
                media: nextMedia,
                mediaById: new Map(nextMedia.map((m) => [m.id, m])),
                uploads: s.uploads.map((u) =>
                  u.id === taskId ? { ...u, progress: 1, status: 'done' } : u
                ),
              };
            });

            if (item.hasAudio) get().ensureWaveform(item.id);
            if (item.type === 'video') get().ensureFilmstrip(item.id);

            setTimeout(() => {
              set((s) => ({ uploads: s.uploads.filter((u) => u.id !== taskId) }));
            }, 1800);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Upload failed';
            set((s) => ({
              uploads: s.uploads.map((u) =>
                u.id === taskId ? { ...u, status: 'error', error: msg } : u
              ),
            }));
            get().addToast('error', `${file.name}: ${msg}`);
            setTimeout(() => {
              set((s) => ({ uploads: s.uploads.filter((u) => u.id !== taskId) }));
            }, 5000);
          }
        })
      );

      if (imported.length > 0) {
        get().addToast(
          'success',
          imported.length === 1
            ? `Imported ${imported[0].name}`
            : `Imported ${imported.length} media files`
        );
      }
      return imported;
    },

    deleteMediaItem: async (mediaId) => {
      try {
        await api.deleteMedia(mediaId);
        set((s) => {
          const next = s.media.filter((m) => m.id !== mediaId);
          return { media: next, mediaById: new Map(next.map((m) => [m.id, m])) };
        });
        get().addToast('info', 'Media removed');
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Cannot delete media');
      }
    },

    ensureWaveform: (mediaId) => {
      if (get().waveforms[mediaId] || loadingWaveforms.has(mediaId)) return;
      loadingWaveforms.add(mediaId);
      api
        .getMediaWaveform(mediaId)
        .then((wave) => {
          set((s) => ({ waveforms: { ...s.waveforms, [mediaId]: wave } }));
        })
        .catch(() => {})
        .finally(() => loadingWaveforms.delete(mediaId));
    },

    ensureFilmstrip: (mediaId) => {
      if (get().filmstrips[mediaId] || loadingFilmstrips.has(mediaId)) return;
      loadingFilmstrips.add(mediaId);
      api
        .getMediaFilmstripMeta(mediaId)
        .then((meta) => {
          set((s) => ({ filmstrips: { ...s.filmstrips, [mediaId]: meta } }));
        })
        .catch(() => {})
        .finally(() => loadingFilmstrips.delete(mediaId));
    },

    setSelection: (selection) => set({ selection }),
    setTool: (tool) => set({ tool }),
    setLeftTab: (leftTab) => set({ leftTab }),
    setSnapping: (snapping) => set({ snapping }),
    setRippleMode: (rippleMode) => set({ rippleMode }),
    setShowSafeGuides: (showSafeGuides) => set({ showSafeGuides }),
    setZoomPxPerSec: (zoomPxPerSec) =>
      set({ zoomPxPerSec: Math.max(12, Math.min(400, zoomPxPerSec)) }),
    setExportModalOpen: (exportModalOpen) => {
      set({ exportModalOpen });
      if (exportModalOpen) void get().refreshExports();
    },
    setShortcutsModalOpen: (shortcutsModalOpen) => set({ shortcutsModalOpen }),

    commitEdit: (label, mutator) => {
      const curr = get().project;
      if (!curr) return;
      const before = cloneProject(curr);
      const next = cloneProject(curr);
      mutator(next);
      syncClockBounds(next);
      set((s) => ({
        project: next,
        undoStack: [...s.undoStack.slice(-99), { label, project: before }],
        redoStack: [],
      }));
      scheduleSave();
    },

    beginGesture: (label) => {
      const curr = get().project;
      if (!curr || get().gestureBaseline) return;
      set({ gestureBaseline: { label, project: cloneProject(curr) } });
    },

    mutateGesture: (mutator) => {
      const curr = get().project;
      if (!curr) return;
      const next = cloneProject(curr);
      mutator(next);
      syncClockBounds(next);
      set({ project: next });
    },

    endGesture: () => {
      const baseline = get().gestureBaseline;
      const curr = get().project;
      if (!baseline || !curr) {
        set({ gestureBaseline: null });
        return;
      }
      const changed = JSON.stringify(baseline.project) !== JSON.stringify(curr);
      if (changed) {
        set((s) => ({
          gestureBaseline: null,
          undoStack: [...s.undoStack.slice(-99), baseline],
          redoStack: [],
        }));
        scheduleSave();
      } else {
        set({ gestureBaseline: null });
      }
    },

    undo: () => {
      const { undoStack, project } = get();
      if (!project || undoStack.length === 0) return;
      const entry = undoStack[undoStack.length - 1];
      const currentVersion = project.version;
      const restored: Project = { ...cloneProject(entry.project), version: currentVersion };
      syncClockBounds(restored);
      set((s) => ({
        project: restored,
        undoStack: s.undoStack.slice(0, -1),
        redoStack: [...s.redoStack.slice(-99), { label: entry.label, project: cloneProject(project) }],
      }));
      scheduleSave();
      get().addToast('info', `Undid: ${entry.label}`);
    },

    redo: () => {
      const { redoStack, project } = get();
      if (!project || redoStack.length === 0) return;
      const entry = redoStack[redoStack.length - 1];
      const currentVersion = project.version;
      const restored: Project = { ...cloneProject(entry.project), version: currentVersion };
      syncClockBounds(restored);
      set((s) => ({
        project: restored,
        redoStack: s.redoStack.slice(0, -1),
        undoStack: [...s.undoStack.slice(-99), { label: entry.label, project: cloneProject(project) }],
      }));
      scheduleSave();
      get().addToast('info', `Redid: ${entry.label}`);
    },

    addMediaToTimeline: (mediaId, target, atTime, trackLane) => {
      const media = get().mediaById.get(mediaId);
      const curr = get().project;
      if (!media || !curr) return;

      if (target === 'audio' && !media.hasAudio) {
        get().addToast('error', `"${media.name}" has no audio track`);
        return;
      }
      if ((target === 'v1' || target === 'v2') && media.type === 'audio') {
        target = 'audio';
      }

      if (target === 'v1') {
        const defaultDur = media.type === 'image' ? 4 : Math.max(0.1, media.duration ?? 4);
        const endOfV1 = curr.clips.reduce((acc, c) => Math.max(acc, getClipEnd(c)), 0);
        const desiredStart = atTime !== undefined ? Math.max(0, atTime) : endOfV1;
        const start = resolveNonOverlappingStart(curr.clips, null, desiredStart, defaultDur);
        const newClip: ClipItem = {
          id: uid('c'),
          mediaId: media.id,
          start: roundTime(start),
          in: 0,
          out: roundTime(defaultDur),
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
          label: media.name,
        };
        get().commitEdit(`Add ${media.name}`, (p) => {
          p.clips = [...p.clips, newClip].sort((a, b) => a.start - b.start);
        });
        set({ selection: { kind: 'clip', id: newClip.id } });
        return;
      }

      if (target === 'v2') {
        const defaultDur = media.type === 'image' ? 4 : Math.max(0.1, media.duration ?? 4);
        const start = roundTime(Math.max(0, atTime ?? playbackClock.getTime()));
        const existingOverlays = curr.overlays ?? [];
        const lane =
          trackLane ??
          findOpenTrackLane(existingOverlays, getClipEnd, start, start + defaultDur, 0);
        const newOverlay: OverlayClipItem = {
          id: uid('ov'),
          mediaId: media.id,
          start,
          in: 0,
          out: roundTime(defaultDur),
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
          track: lane,
          transform: { fit: 'contain', scale: 0.42, x: 0.25, y: -0.22, rotation: 0, opacity: 1 },
          label: media.name,
        };
        get().commitEdit(`Add overlay ${media.name}`, (p) => {
          p.overlays = [...(p.overlays ?? []), newOverlay];
        });
        set({ selection: { kind: 'overlay', id: newOverlay.id } });
        return;
      }

      // Audio track
      const dur = Math.max(0.1, media.duration ?? 4);
      const start = roundTime(Math.max(0, atTime ?? playbackClock.getTime()));
      const lane =
        trackLane ?? findOpenTrackLane(curr.audio, getClipEnd, start, start + dur, 0);
      const newAudio: AudioClipItem = {
        id: uid('a'),
        mediaId: media.id,
        start,
        in: 0,
        out: roundTime(dur),
        volume: media.type === 'audio' ? 0.8 : 1,
        fadeIn: 0,
        fadeOut: 0,
        track: lane,
        label: media.name,
      };
      get().commitEdit(`Add audio ${media.name}`, (p) => {
        p.audio = [...p.audio, newAudio];
      });
      set({ selection: { kind: 'audio', id: newAudio.id } });
    },

    addTitleFromPreset: (presetId, atTime) => {
      const curr = get().project;
      if (!curr) return;
      const preset = TITLE_PRESETS.find((p) => p.id === presetId) ?? TITLE_PRESETS[0];
      const start = roundTime(Math.max(0, atTime ?? playbackClock.getTime()));
      const end = roundTime(start + 3.5);
      const lane = findOpenTrackLane(curr.titles, (t) => t.end, start, end, 0);
      const newTitle: TitleItem = {
        ...preset.defaults,
        id: uid('t'),
        start,
        end,
        track: lane,
      };
      get().commitEdit(`Add title "${preset.name}"`, (p) => {
        p.titles = [...p.titles, newTitle];
      });
      set({ selection: { kind: 'title', id: newTitle.id } });
    },

    updateClip: (id, patch, live = false, label = 'Edit clip') => {
      const apply = (p: Project) => {
        const idx = p.clips.findIndex((c) => c.id === id);
        if (idx === -1) return;
        p.clips[idx] = { ...p.clips[idx], ...patch };
        p.clips.sort((a, b) => a.start - b.start);
      };
      if (live) get().mutateGesture(apply);
      else get().commitEdit(label, apply);
    },

    updateOverlay: (id, patch, live = false, label = 'Edit overlay') => {
      const apply = (p: Project) => {
        const list = p.overlays ?? [];
        const idx = list.findIndex((o) => o.id === id);
        if (idx === -1) return;
        list[idx] = { ...list[idx], ...patch };
        p.overlays = list;
      };
      if (live) get().mutateGesture(apply);
      else get().commitEdit(label, apply);
    },

    updateAudio: (id, patch, live = false, label = 'Edit audio') => {
      const apply = (p: Project) => {
        const idx = p.audio.findIndex((a) => a.id === id);
        if (idx === -1) return;
        p.audio[idx] = { ...p.audio[idx], ...patch };
      };
      if (live) get().mutateGesture(apply);
      else get().commitEdit(label, apply);
    },

    updateTitle: (id, patch, live = false, label = 'Edit title') => {
      const apply = (p: Project) => {
        const idx = p.titles.findIndex((t) => t.id === id);
        if (idx === -1) return;
        p.titles[idx] = { ...p.titles[idx], ...patch };
      };
      if (live) get().mutateGesture(apply);
      else get().commitEdit(label, apply);
    },

    updateProjectMeta: (patch) => {
      get().commitEdit('Update project settings', (p) => {
        if (patch.name !== undefined) p.name = patch.name;
        if (patch.width !== undefined) p.width = patch.width;
        if (patch.height !== undefined) p.height = patch.height;
        if (patch.fps !== undefined) p.fps = patch.fps;
      });
    },

    updateTrackState: (trackKey, patch) => {
      get().commitEdit(`Toggle track ${trackKey}`, (p) => {
        const states = { ...(p.trackStates ?? {}) };
        states[trackKey] = { ...(states[trackKey] ?? {}), ...patch };
        p.trackStates = states;
      });
    },

    splitAtTime: (time, explicitTarget) => {
      const curr = get().project;
      if (!curr) return false;
      const minSlice = 0.06;
      const target = explicitTarget ?? get().selection;

      // Try splitting explicit/selected target first
      if (target) {
        if (target.kind === 'clip') {
          const c = curr.clips.find((x) => x.id === target.id);
          if (c) {
            const end = getClipEnd(c);
            if (time > c.start + minSlice && time < end - minSlice) {
              const media = get().mediaById.get(c.mediaId);
              const speed = getClipSpeed(c);
              const localElapsed = time - c.start;
              const rightId = uid('c');
              get().commitEdit('Split clip', (p) => {
                const idx = p.clips.findIndex((x) => x.id === c.id);
                if (idx === -1) return;
                const orig = p.clips[idx];
                if (media?.type === 'image') {
                  const leftDur = roundTime(localElapsed * speed);
                  const rightDur = roundTime(orig.out - leftDur);
                  const left: ClipItem = { ...orig, out: leftDur, fadeOut: 0 };
                  const right: ClipItem = {
                    ...orig,
                    id: rightId,
                    start: roundTime(time),
                    in: 0,
                    out: rightDur,
                    fadeIn: 0,
                    transitionIn: null,
                  };
                  p.clips.splice(idx, 1, left, right);
                } else {
                  const splitSrc = roundTime(orig.in + localElapsed * speed);
                  const left: ClipItem = { ...orig, out: splitSrc, fadeOut: 0 };
                  const right: ClipItem = {
                    ...orig,
                    id: rightId,
                    start: roundTime(time),
                    in: splitSrc,
                    fadeIn: 0,
                    transitionIn: null,
                  };
                  p.clips.splice(idx, 1, left, right);
                }
                p.clips.sort((a, b) => a.start - b.start);
              });
              set({ selection: { kind: 'clip', id: rightId } });
              return true;
            }
          }
        } else if (target.kind === 'overlay') {
          const o = (curr.overlays ?? []).find((x) => x.id === target.id);
          if (o) {
            const end = getClipEnd(o);
            if (time > o.start + minSlice && time < end - minSlice) {
              const media = get().mediaById.get(o.mediaId);
              const speed = getClipSpeed(o);
              const localElapsed = time - o.start;
              const rightId = uid('ov');
              get().commitEdit('Split overlay', (p) => {
                const list = p.overlays ?? [];
                const idx = list.findIndex((x) => x.id === o.id);
                if (idx === -1) return;
                const orig = list[idx];
                if (media?.type === 'image') {
                  const leftDur = roundTime(localElapsed * speed);
                  const rightDur = roundTime(orig.out - leftDur);
                  list.splice(
                    idx,
                    1,
                    { ...orig, out: leftDur, fadeOut: 0 },
                    { ...orig, id: rightId, start: roundTime(time), in: 0, out: rightDur, fadeIn: 0 }
                  );
                } else {
                  const splitSrc = roundTime(orig.in + localElapsed * speed);
                  list.splice(
                    idx,
                    1,
                    { ...orig, out: splitSrc, fadeOut: 0 },
                    { ...orig, id: rightId, start: roundTime(time), in: splitSrc, fadeIn: 0 }
                  );
                }
                p.overlays = list;
              });
              set({ selection: { kind: 'overlay', id: rightId } });
              return true;
            }
          }
        } else if (target.kind === 'audio') {
          const a = curr.audio.find((x) => x.id === target.id);
          if (a) {
            const end = getClipEnd(a);
            if (time > a.start + minSlice && time < end - minSlice) {
              const speed = getClipSpeed(a);
              const splitSrc = roundTime(a.in + (time - a.start) * speed);
              const rightId = uid('a');
              get().commitEdit('Split audio', (p) => {
                const idx = p.audio.findIndex((x) => x.id === a.id);
                if (idx === -1) return;
                const orig = p.audio[idx];
                p.audio.splice(
                  idx,
                  1,
                  { ...orig, out: splitSrc, fadeOut: 0 },
                  { ...orig, id: rightId, start: roundTime(time), in: splitSrc, fadeIn: 0 }
                );
              });
              set({ selection: { kind: 'audio', id: rightId } });
              return true;
            }
          }
        } else if (target.kind === 'title') {
          const t = curr.titles.find((x) => x.id === target.id);
          if (t && time > t.start + minSlice && time < t.end - minSlice) {
            const rightId = uid('t');
            get().commitEdit('Split title', (p) => {
              const idx = p.titles.findIndex((x) => x.id === t.id);
              if (idx === -1) return;
              const orig = p.titles[idx];
              p.titles.splice(
                idx,
                1,
                { ...orig, end: roundTime(time), fadeOut: 0 },
                { ...orig, id: rightId, start: roundTime(time), fadeIn: 0, animation: 'none' }
              );
            });
            set({ selection: { kind: 'title', id: rightId } });
            return true;
          }
        }
      }

      // Fallback: find V1 clip under playhead if nothing splittable was selected
      const v1Hit = curr.clips.find((c) => time > c.start + minSlice && time < getClipEnd(c) - minSlice);
      if (v1Hit) {
        return get().splitAtTime(time, { kind: 'clip', id: v1Hit.id });
      }
      const aHit = curr.audio.find((a) => time > a.start + minSlice && time < getClipEnd(a) - minSlice);
      if (aHit) {
        return get().splitAtTime(time, { kind: 'audio', id: aHit.id });
      }
      const tHit = curr.titles.find((t) => time > t.start + minSlice && time < t.end - minSlice);
      if (tHit) {
        return get().splitAtTime(time, { kind: 'title', id: tHit.id });
      }
      return false;
    },

    deleteSelected: (ripple = false) => {
      const sel = get().selection;
      const curr = get().project;
      if (!sel || !curr) return;

      if (sel.kind === 'clip') {
        const target = curr.clips.find((c) => c.id === sel.id);
        if (!target) return;
        const removedDur = getClipTimelineDuration(target);
        const removedStart = target.start;
        get().commitEdit(ripple ? 'Ripple delete clip' : 'Delete clip', (p) => {
          p.clips = p.clips.filter((c) => c.id !== sel.id);
          if (ripple || get().rippleMode) {
            p.clips = p.clips.map((c) =>
              c.start > removedStart
                ? { ...c, start: roundTime(Math.max(0, c.start - removedDur)) }
                : c
            );
          }
        });
      } else if (sel.kind === 'overlay') {
        get().commitEdit('Delete overlay', (p) => {
          p.overlays = (p.overlays ?? []).filter((o) => o.id !== sel.id);
        });
      } else if (sel.kind === 'audio') {
        get().commitEdit('Delete audio', (p) => {
          p.audio = p.audio.filter((a) => a.id !== sel.id);
        });
      } else if (sel.kind === 'title') {
        get().commitEdit('Delete title', (p) => {
          p.titles = p.titles.filter((t) => t.id !== sel.id);
        });
      }

      set({ selection: null });
    },

    copySelected: () => {
      const sel = get().selection;
      const curr = get().project;
      if (!sel || !curr) return;
      if (sel.kind === 'clip') {
        const item = curr.clips.find((c) => c.id === sel.id);
        if (item) set({ clipboard: { kind: 'clip', item: JSON.parse(JSON.stringify(item)) } });
      } else if (sel.kind === 'overlay') {
        const item = (curr.overlays ?? []).find((o) => o.id === sel.id);
        if (item) set({ clipboard: { kind: 'overlay', item: JSON.parse(JSON.stringify(item)) } });
      } else if (sel.kind === 'audio') {
        const item = curr.audio.find((a) => a.id === sel.id);
        if (item) set({ clipboard: { kind: 'audio', item: JSON.parse(JSON.stringify(item)) } });
      } else if (sel.kind === 'title') {
        const item = curr.titles.find((t) => t.id === sel.id);
        if (item) set({ clipboard: { kind: 'title', item: JSON.parse(JSON.stringify(item)) } });
      }
      get().addToast('info', 'Copied to clipboard');
    },

    pasteAtTime: (time) => {
      const clip = get().clipboard;
      const curr = get().project;
      if (!clip || !curr) return;
      const at = roundTime(Math.max(0, time));

      if (clip.kind === 'clip') {
        const dur = getClipTimelineDuration(clip.item);
        const start = resolveNonOverlappingStart(curr.clips, null, at, dur);
        const copy: ClipItem = { ...JSON.parse(JSON.stringify(clip.item)), id: uid('c'), start, transitionIn: null };
        get().commitEdit('Paste clip', (p) => {
          p.clips = [...p.clips, copy].sort((a, b) => a.start - b.start);
        });
        set({ selection: { kind: 'clip', id: copy.id } });
      } else if (clip.kind === 'overlay') {
        const copy: OverlayClipItem = { ...JSON.parse(JSON.stringify(clip.item)), id: uid('ov'), start: at };
        get().commitEdit('Paste overlay', (p) => {
          p.overlays = [...(p.overlays ?? []), copy];
        });
        set({ selection: { kind: 'overlay', id: copy.id } });
      } else if (clip.kind === 'audio') {
        const dur = getClipTimelineDuration(clip.item);
        const lane = findOpenTrackLane(curr.audio, getClipEnd, at, at + dur, clip.item.track ?? 0);
        const copy: AudioClipItem = { ...JSON.parse(JSON.stringify(clip.item)), id: uid('a'), start: at, track: lane };
        get().commitEdit('Paste audio', (p) => {
          p.audio = [...p.audio, copy];
        });
        set({ selection: { kind: 'audio', id: copy.id } });
      } else if (clip.kind === 'title') {
        const dur = clip.item.end - clip.item.start;
        const lane = findOpenTrackLane(curr.titles, (t) => t.end, at, at + dur, clip.item.track ?? 0);
        const copy: TitleItem = {
          ...JSON.parse(JSON.stringify(clip.item)),
          id: uid('t'),
          start: at,
          end: roundTime(at + dur),
          track: lane,
        };
        get().commitEdit('Paste title', (p) => {
          p.titles = [...p.titles, copy];
        });
        set({ selection: { kind: 'title', id: copy.id } });
      }
    },

    duplicateSelected: () => {
      const sel = get().selection;
      const curr = get().project;
      if (!sel || !curr) return;
      get().copySelected();
      let pasteT = playbackClock.getTime();
      if (sel.kind === 'clip') {
        const c = curr.clips.find((x) => x.id === sel.id);
        if (c) pasteT = getClipEnd(c);
      } else if (sel.kind === 'overlay') {
        const o = (curr.overlays ?? []).find((x) => x.id === sel.id);
        if (o) pasteT = getClipEnd(o);
      } else if (sel.kind === 'audio') {
        const a = curr.audio.find((x) => x.id === sel.id);
        if (a) pasteT = getClipEnd(a);
      } else if (sel.kind === 'title') {
        const t = curr.titles.find((x) => x.id === sel.id);
        if (t) pasteT = t.end;
      }
      get().pasteAtTime(pasteT);
    },

    detachAudioFromClip: (clipId) => {
      const curr = get().project;
      if (!curr) return;
      const clip = curr.clips.find((c) => c.id === clipId);
      if (!clip) return;
      const media = get().mediaById.get(clip.mediaId);
      if (!media || !media.hasAudio) {
        get().addToast('error', 'This clip has no embedded audio');
        return;
      }
      const dur = getClipTimelineDuration(clip);
      const lane = findOpenTrackLane(curr.audio, getClipEnd, clip.start, clip.start + dur, 0);
      const newAudio: AudioClipItem = {
        id: uid('a'),
        mediaId: clip.mediaId,
        start: clip.start,
        in: clip.in,
        out: clip.out,
        volume: clip.volume,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
        speed: clip.speed,
        track: lane,
        label: `${clip.label || media.name} (Audio)`,
      };
      get().commitEdit('Detach audio', (p) => {
        const idx = p.clips.findIndex((c) => c.id === clipId);
        if (idx !== -1) {
          p.clips[idx] = { ...p.clips[idx], muted: true, volume: 0 };
        }
        p.audio = [...p.audio, newAudio];
      });
      set({ selection: { kind: 'audio', id: newAudio.id } });
      get().addToast('success', 'Detached audio to track A' + (lane + 1));
    },

    applyTransitionToClip: (clipId, transition) => {
      get().commitEdit(transition ? `Add ${transition.type} transition` : 'Remove transition', (p) => {
        const idx = p.clips.findIndex((c) => c.id === clipId);
        if (idx === -1) return;
        p.clips[idx] = { ...p.clips[idx], transitionIn: transition };
      });
    },

    applyColorPresetToSelected: (presetId) => {
      const sel = get().selection;
      if (!sel || (sel.kind !== 'clip' && sel.kind !== 'overlay')) {
        get().addToast('info', 'Select a video or image clip first');
        return;
      }
      const preset = COLOR_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      if (sel.kind === 'clip') {
        get().updateClip(sel.id, { color: { ...preset.grade } }, false, `Color look: ${preset.name}`);
      } else {
        get().updateOverlay(sel.id, { color: { ...preset.grade } }, false, `Color look: ${preset.name}`);
      }
    },

    addMarker: (time, label, color = '#f59e0b') => {
      const t = roundTime(Math.max(0, time));
      const existingCount = get().project?.markers?.length ?? 0;
      const marker: TimelineMarker = {
        id: uid('m'),
        time: t,
        label: label || `Chapter ${existingCount + 1}`,
        color,
      };
      get().commitEdit('Add marker', (p) => {
        p.markers = [...(p.markers ?? []), marker].sort((a, b) => a.time - b.time);
      });
    },

    updateMarker: (id, patch) => {
      get().commitEdit('Edit marker', (p) => {
        p.markers = (p.markers ?? [])
          .map((m) => (m.id === id ? { ...m, ...patch } : m))
          .sort((a, b) => a.time - b.time);
      });
    },

    deleteMarker: (id) => {
      get().commitEdit('Delete marker', (p) => {
        p.markers = (p.markers ?? []).filter((m) => m.id !== id);
      });
    },

    refreshExports: async () => {
      const proj = get().project;
      if (!proj) return;
      try {
        const list = await api.listProjectExports(proj.id);
        set({ exports: list });
        ensureExportPolling();
      } catch {
        // ignore transient polling failure
      }
    },

    triggerExport: async () => {
      const proj = get().project;
      if (!proj) return null;
      await get().flushSaveNow(false);
      try {
        const job = await api.startExport(proj.id);
        set((s) => ({ exports: [job, ...s.exports.filter((e) => e.id !== job.id)] }));
        ensureExportPolling();
        get().addToast('success', 'Export started');
        return job;
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Could not start export');
        return null;
      }
    },

    cancelExportJob: async (exportId) => {
      try {
        const cancelled = await api.cancelExport(exportId);
        set((s) => ({
          exports: s.exports.map((e) => (e.id === exportId ? cancelled : e)),
        }));
        ensureExportPolling();
        get().addToast('info', 'Export cancelled');
      } catch (err) {
        get().addToast('error', err instanceof Error ? err.message : 'Could not cancel export');
      }
    },
  };
});
