import { create } from 'zustand';
import {
  getClipDuration,
  getClipEnd,
  getClipSpeed,
  getProjectDuration,
  resolveMainTrackPosition,
  sortClipsByStart,
} from '@shared/timelineMath';
import type {
  AudioClip,
  Clip,
  ExportJob,
  MediaItem,
  OverlayClip,
  Project,
  ProjectData,
  TimelineMarker,
  TitleItem,
  WaveformData,
} from '@shared/types';
import * as api from '../api';

export type Selection =
  | { kind: 'clip'; id: string }
  | { kind: 'audio'; id: string }
  | { kind: 'title'; id: string }
  | { kind: 'overlay'; id: string }
  | null;

export type TimelineTool = 'select' | 'blade' | 'hand';
export type SidebarTab = 'media' | 'titles' | 'effects' | 'audio';
export type SaveState = 'saved' | 'saving' | 'dirty' | 'error';

export interface UploadTask {
  tempId: string;
  name: string;
  progress: number;
  error?: string;
}

export interface ToastMessage {
  id: string;
  text: string;
  kind: 'info' | 'success' | 'error';
}

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function cloneProjectData(p: Project): ProjectData {
  const copy = structuredClone(p) as Partial<Project>;
  delete copy.id;
  delete copy.version;
  return copy as ProjectData;
}

function applyProjectData(base: Project, data: ProjectData): Project {
  return {
    ...structuredClone(data),
    id: base.id,
    version: base.version,
  };
}

function setUrlProjectId(id: string): void {
  const url = new URL(window.location.href);
  if (url.searchParams.get('project') !== id) {
    url.searchParams.set('project', id);
    window.history.replaceState(null, '', url.toString());
  }
}

const MAX_HISTORY = 120;

// Serialized save scheduler state outside Zustand for zero re-render overhead
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveInFlight = false;
let pendingSaveAgain = false;

interface EditorStoreState {
  initialized: boolean;
  loading: boolean;
  media: MediaItem[];
  waveforms: Record<string, WaveformData>;
  uploads: UploadTask[];
  projects: Project[];
  project: Project | null;

  // History
  past: ProjectData[];
  future: ProjectData[];
  inTransaction: boolean;

  // Persistence
  saveState: SaveState;
  saveError: string | null;

  // Playback & Transport
  currentTime: number;
  isPlaying: boolean;
  playbackRate: number;
  loopPlayback: boolean;
  masterVolume: number;
  masterMuted: boolean;

  // Editor Workspace State
  selection: Selection;
  activeTool: TimelineTool;
  sidebarTab: SidebarTab;
  snapping: boolean;
  rippleMode: boolean;
  zoom: number; // pixels per second
  showSafeZones: boolean;
  trackMutes: Record<string, boolean>;
  trackSolos: Record<string, boolean>;

  // Modals
  exportModalOpen: boolean;
  shortcutsModalOpen: boolean;
  projectModalOpen: boolean;

  // Exports
  exports: ExportJob[];
  activeExportId: string | null;

  // Notifications
  toasts: ToastMessage[];

  // Lifecycle Actions
  init: () => Promise<void>;
  notify: (text: string, kind?: ToastMessage['kind']) => void;
  dismissToast: (id: string) => void;

  // Project Management
  openProject: (id: string) => Promise<void>;
  createNewProject: (opts: { name: string; width: number; height: number; fps: number }) => Promise<void>;
  deleteCurrentProject: (id: string) => Promise<void>;
  updateProjectSettings: (patch: Partial<Pick<ProjectData, 'name' | 'width' | 'height' | 'fps' | 'backgroundColor'>>) => void;

  // Media Management
  uploadFiles: (files: FileList | File[]) => Promise<MediaItem[]>;
  removeMedia: (id: string) => Promise<void>;
  ensureWaveform: (mediaId: string) => Promise<void>;

  // History & Mutations
  beginTransaction: () => void;
  endTransaction: () => void;
  mutateProject: (mutator: (draft: Project) => void, recordHistory?: boolean) => void;
  undo: () => void;
  redo: () => void;
  flushSave: (keepalive?: boolean) => Promise<void>;

  // Timeline Editing Operations
  addClipFromMedia: (mediaId: string, startTime?: number) => void;
  addAudioFromMedia: (mediaId: string, startTime?: number, track?: number) => void;
  addOverlayFromMedia: (mediaId: string, startTime?: number) => void;
  addTitle: (preset?: Partial<TitleItem>, startTime?: number) => void;
  updateClip: (id: string, patch: Partial<Clip>, recordHistory?: boolean) => void;
  updateAudioClip: (id: string, patch: Partial<AudioClip>, recordHistory?: boolean) => void;
  updateTitle: (id: string, patch: Partial<TitleItem>, recordHistory?: boolean) => void;
  updateOverlay: (id: string, patch: Partial<OverlayClip>, recordHistory?: boolean) => void;
  splitAtTime: (time: number, target?: Selection) => void;
  deleteSelected: (ripple?: boolean) => void;
  duplicateSelected: () => void;
  detachAudioFromClip: (clipId: string) => void;
  addMarker: (time?: number, label?: string, color?: string) => void;
  deleteMarker: (id: string) => void;

  // Playback & UI Actions
  setCurrentTime: (t: number) => void;
  setIsPlaying: (playing: boolean) => void;
  togglePlay: () => void;
  setPlaybackRate: (rate: number) => void;
  setLoopPlayback: (loop: boolean) => void;
  setMasterVolume: (vol: number) => void;
  toggleMasterMute: () => void;
  setSelection: (sel: Selection) => void;
  setActiveTool: (tool: TimelineTool) => void;
  setSidebarTab: (tab: SidebarTab) => void;
  toggleSnapping: () => void;
  toggleRippleMode: () => void;
  setZoom: (z: number) => void;
  toggleSafeZones: () => void;
  toggleTrackMute: (trackKey: string) => void;
  toggleTrackSolo: (trackKey: string) => void;
  setExportModalOpen: (open: boolean) => void;
  setShortcutsModalOpen: (open: boolean) => void;
  setProjectModalOpen: (open: boolean) => void;

  // Exports
  refreshProjectExports: () => Promise<void>;
  triggerExport: () => Promise<void>;
  pollExport: (id: string) => Promise<ExportJob | null>;
  cancelExportJob: (id: string) => Promise<void>;
}

export const useEditorStore = create<EditorStoreState>((set, get) => {
  const scheduleSave = () => {
    set({ saveState: 'dirty', saveError: null });
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void get().flushSave(false);
    }, 350);
  };

  return {
    initialized: false,
    loading: true,
    media: [],
    waveforms: {},
    uploads: [],
    projects: [],
    project: null,

    past: [],
    future: [],
    inTransaction: false,

    saveState: 'saved',
    saveError: null,

    currentTime: 0,
    isPlaying: false,
    playbackRate: 1,
    loopPlayback: false,
    masterVolume: 1,
    masterMuted: false,

    selection: null,
    activeTool: 'select',
    sidebarTab: 'media',
    snapping: true,
    rippleMode: false,
    zoom: 80,
    showSafeZones: false,
    trackMutes: {},
    trackSolos: {},

    exportModalOpen: false,
    shortcutsModalOpen: false,
    projectModalOpen: false,

    exports: [],
    activeExportId: null,
    toasts: [],

    notify: (text, kind = 'info') => {
      const id = makeId('toast');
      set((s) => ({ toasts: [...s.toasts.slice(-4), { id, text, kind }] }));
      setTimeout(() => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      }, 3600);
    },

    dismissToast: (id) => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    },

    init: async () => {
      if (get().initialized) return;
      set({ loading: true });
      try {
        const [mediaList, projectList] = await Promise.all([api.listMedia(), api.listProjects()]);
        const params = new URLSearchParams(window.location.search);
        const requestedId = params.get('project');

        let activeProject: Project | null = null;
        if (requestedId) {
          try {
            activeProject = await api.getProject(requestedId);
          } catch {
            get().notify('Requested project not found — opening workspace', 'error');
          }
        }

        if (!activeProject && projectList.length > 0) {
          activeProject = projectList[projectList.length - 1];
        }

        let updatedProjects = projectList;
        if (!activeProject) {
          activeProject = await api.createProject({
            name: 'Untitled Project',
            width: 1920,
            height: 1080,
            fps: 30,
            clips: [],
            audio: [],
            titles: [],
          });
          updatedProjects = [...projectList, activeProject];
        }

        setUrlProjectId(activeProject.id);
        set({
          initialized: true,
          loading: false,
          media: mediaList,
          projects: updatedProjects,
          project: activeProject,
          past: [],
          future: [],
          saveState: 'saved',
          currentTime: 0,
        });

        // Preload waveforms for media with audio
        for (const m of mediaList) {
          if (m.hasAudio) void get().ensureWaveform(m.id);
        }
        void get().refreshProjectExports();
      } catch (err) {
        set({ loading: false, initialized: true });
        get().notify(err instanceof Error ? err.message : 'Failed to load workspace', 'error');
      }
    },

    openProject: async (id) => {
      await get().flushSave(false);
      try {
        const p = await api.getProject(id);
        setUrlProjectId(p.id);
        set({
          project: p,
          past: [],
          future: [],
          selection: null,
          currentTime: 0,
          isPlaying: false,
          saveState: 'saved',
          saveError: null,
        });
        void get().refreshProjectExports();
      } catch (err) {
        get().notify(err instanceof Error ? err.message : 'Failed to open project', 'error');
      }
    },

    createNewProject: async ({ name, width, height, fps }) => {
      await get().flushSave(false);
      try {
        const created = await api.createProject({
          name: name.trim() || 'Untitled Project',
          width,
          height,
          fps,
          clips: [],
          audio: [],
          titles: [],
        });
        setUrlProjectId(created.id);
        set((s) => ({
          projects: [...s.projects, created],
          project: created,
          past: [],
          future: [],
          selection: null,
          currentTime: 0,
          isPlaying: false,
          saveState: 'saved',
          exports: [],
          activeExportId: null,
        }));
        get().notify(`Created "${created.name}"`, 'success');
      } catch (err) {
        get().notify(err instanceof Error ? err.message : 'Could not create project', 'error');
      }
    },

    deleteCurrentProject: async (id) => {
      try {
        await api.deleteProject(id);
        const remaining = get().projects.filter((p) => p.id !== id);
        set({ projects: remaining });
        if (get().project?.id === id) {
          if (remaining.length > 0) {
            await get().openProject(remaining[remaining.length - 1].id);
          } else {
            await get().createNewProject({ name: 'Untitled Project', width: 1920, height: 1080, fps: 30 });
          }
        }
        get().notify('Project deleted', 'info');
      } catch (err) {
        get().notify(err instanceof Error ? err.message : 'Failed to delete project', 'error');
      }
    },

    updateProjectSettings: (patch) => {
      get().mutateProject((draft) => {
        if (patch.name !== undefined) draft.name = patch.name;
        if (patch.width !== undefined) draft.width = patch.width;
        if (patch.height !== undefined) draft.height = patch.height;
        if (patch.fps !== undefined) draft.fps = patch.fps;
        if (patch.backgroundColor !== undefined) draft.backgroundColor = patch.backgroundColor;
      }, true);
    },

    uploadFiles: async (fileList) => {
      const files = Array.from(fileList);
      const uploaded: MediaItem[] = [];
      await Promise.all(
        files.map(async (file) => {
          const tempId = makeId('up');
          set((s) => ({ uploads: [...s.uploads, { tempId, name: file.name, progress: 0 }] }));
          try {
            const item = await api.uploadMedia(file, (fraction) => {
              set((s) => ({
                uploads: s.uploads.map((u) => (u.tempId === tempId ? { ...u, progress: fraction } : u)),
              }));
            });
            uploaded.push(item);
            set((s) => ({
              media: [...s.media, item],
              uploads: s.uploads.filter((u) => u.tempId !== tempId),
            }));
            if (item.hasAudio) {
              void get().ensureWaveform(item.id);
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Upload failed';
            get().notify(`Could not import "${file.name}": ${msg}`, 'error');
            set((s) => ({ uploads: s.uploads.filter((u) => u.tempId !== tempId) }));
          }
        })
      );
      if (uploaded.length > 0) {
        get().notify(
          uploaded.length === 1 ? `Imported "${uploaded[0].name}"` : `Imported ${uploaded.length} files`,
          'success'
        );
      }
      return uploaded;
    },

    removeMedia: async (id) => {
      // Flush pending saves first so server has latest project references
      await get().flushSave(false);
      try {
        await api.deleteMedia(id);
        set((s) => ({ media: s.media.filter((m) => m.id !== id) }));
        get().notify('Media deleted', 'info');
      } catch (err) {
        get().notify(err instanceof Error ? err.message : 'Cannot delete media', 'error');
      }
    },

    ensureWaveform: async (mediaId) => {
      if (get().waveforms[mediaId]) return;
      try {
        const wave = await api.fetchWaveform(mediaId);
        set((s) => ({ waveforms: { ...s.waveforms, [mediaId]: wave } }));
      } catch {
        // ignore waveform errors
      }
    },

    beginTransaction: () => {
      const { project, inTransaction, past } = get();
      if (!project || inTransaction) return;
      const snap = cloneProjectData(project);
      set({
        inTransaction: true,
        past: [...past.slice(-(MAX_HISTORY - 1)), snap],
        future: [],
      });
    },

    endTransaction: () => {
      if (!get().inTransaction) return;
      set({ inTransaction: false });
      scheduleSave();
    },

    mutateProject: (mutator, recordHistory = true) => {
      const { project, past, inTransaction } = get();
      if (!project) return;

      const prevSnap = recordHistory && !inTransaction ? cloneProjectData(project) : null;
      const draft = structuredClone(project);
      mutator(draft);

      set((s) => ({
        project: draft,
        projects: s.projects.map((p) => (p.id === draft.id ? draft : p)),
        past: prevSnap ? [...past.slice(-(MAX_HISTORY - 1)), prevSnap] : s.past,
        future: prevSnap ? [] : s.future,
      }));
      scheduleSave();
    },

    undo: () => {
      const { project, past, future } = get();
      if (!project || past.length === 0) return;
      const prev = past[past.length - 1];
      const currentSnap = cloneProjectData(project);
      const restored = applyProjectData(project, prev);
      set((s) => ({
        project: restored,
        projects: s.projects.map((p) => (p.id === restored.id ? restored : p)),
        past: past.slice(0, -1),
        future: [currentSnap, ...future.slice(0, MAX_HISTORY - 1)],
        inTransaction: false,
      }));
      scheduleSave();
    },

    redo: () => {
      const { project, past, future } = get();
      if (!project || future.length === 0) return;
      const next = future[0];
      const currentSnap = cloneProjectData(project);
      const restored = applyProjectData(project, next);
      set((s) => ({
        project: restored,
        projects: s.projects.map((p) => (p.id === restored.id ? restored : p)),
        past: [...past.slice(-(MAX_HISTORY - 1)), currentSnap],
        future: future.slice(1),
        inTransaction: false,
      }));
      scheduleSave();
    },

    flushSave: async (keepalive = false) => {
      if (saveTimer) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
      const { project, saveState } = get();
      if (!project || (saveState === 'saved' && !pendingSaveAgain)) return;

      if (saveInFlight) {
        pendingSaveAgain = true;
        return;
      }

      saveInFlight = true;
      pendingSaveAgain = false;
      set({ saveState: 'saving', saveError: null });

      const payloadToSave = structuredClone(project);
      try {
        const saved = await api.updateProject(payloadToSave, keepalive);
        // Update version on current live project (preserving any edits made while save was in-flight!)
        set((s) => {
          if (!s.project || s.project.id !== saved.id) return {};
          const updatedLive: Project = { ...s.project, version: saved.version };
          return {
            project: updatedLive,
            projects: s.projects.map((p) => (p.id === saved.id ? updatedLive : p)),
            saveState: pendingSaveAgain ? 'dirty' : 'saved',
            saveError: null,
          };
        });
      } catch (err) {
        if (err instanceof api.ApiError && err.status === 409) {
          // Reload latest server version number and re-try once cleanly
          try {
            const latest = await api.getProject(payloadToSave.id);
            const merged: Project = { ...get().project!, version: latest.version };
            const retried = await api.updateProject(merged, keepalive);
            set((s) => {
              if (!s.project || s.project.id !== retried.id) return {};
              const updatedLive: Project = { ...s.project, version: retried.version };
              return {
                project: updatedLive,
                projects: s.projects.map((p) => (p.id === retried.id ? updatedLive : p)),
                saveState: 'saved',
                saveError: null,
              };
            });
          } catch (retryErr) {
            set({
              saveState: 'error',
              saveError: retryErr instanceof Error ? retryErr.message : 'Save conflict',
            });
          }
        } else {
          set({
            saveState: 'error',
            saveError: err instanceof Error ? err.message : 'Save failed',
          });
        }
      } finally {
        saveInFlight = false;
        if (pendingSaveAgain) {
          pendingSaveAgain = false;
          void get().flushSave(false);
        }
      }
    },

    addClipFromMedia: (mediaId, startTime) => {
      const { media, project } = get();
      if (!project) return;
      const item = media.find((m) => m.id === mediaId);
      if (!item) return;

      if (item.type === 'audio') {
        get().addAudioFromMedia(mediaId, startTime ?? get().currentTime);
        return;
      }

      const clipDur = item.type === 'image' ? 4 : Math.max(0.1, item.duration ?? 5);
      const id = makeId('c');
      get().mutateProject((draft) => {
        const sorted = sortClipsByStart(draft.clips);
        const defaultStart = sorted.length > 0 ? getClipEnd(sorted[sorted.length - 1]) : 0;
        const desiredStart = startTime !== undefined ? Math.max(0, startTime) : defaultStart;
        const resolvedStart = resolveMainTrackPosition(draft.clips, id, desiredStart, clipDur);
        const newClip: Clip = {
          id,
          mediaId: item.id,
          start: Math.round(resolvedStart * 1000) / 1000,
          in: 0,
          out: item.type === 'image' ? clipDur : item.duration ?? clipDur,
          volume: 1,
          fadeIn: 0,
          fadeOut: 0,
        };
        draft.clips.push(newClip);
        draft.clips.sort((a, b) => a.start - b.start);
      });
      set({ selection: { kind: 'clip', id } });
    },

    addAudioFromMedia: (mediaId, startTime, track = 0) => {
      const { media, project } = get();
      if (!project) return;
      const item = media.find((m) => m.id === mediaId);
      if (!item || !item.hasAudio) {
        get().notify('This file has no audio stream', 'error');
        return;
      }
      const dur = Math.max(0.1, item.duration ?? 5);
      const id = makeId('a');
      const start = Math.max(0, startTime ?? get().currentTime);
      get().mutateProject((draft) => {
        draft.audio.push({
          id,
          mediaId: item.id,
          start: Math.round(start * 1000) / 1000,
          in: 0,
          out: dur,
          volume: 0.8,
          fadeIn: 0,
          fadeOut: 0,
          track,
        });
      });
      set({ selection: { kind: 'audio', id } });
    },

    addOverlayFromMedia: (mediaId, startTime) => {
      const { media, project } = get();
      if (!project) return;
      const item = media.find((m) => m.id === mediaId);
      if (!item || item.type === 'audio') return;
      const dur = item.type === 'image' ? 4 : Math.max(0.1, item.duration ?? 4);
      const id = makeId('ov');
      const start = Math.max(0, startTime ?? get().currentTime);
      const aspect = item.width && item.height ? item.width / item.height : 16 / 9;
      const projAspect = project.width / project.height;
      const boxW = 0.34;
      const boxH = Math.min(0.6, Math.max(0.15, (boxW * projAspect) / aspect));

      get().mutateProject((draft) => {
        if (!draft.overlays) draft.overlays = [];
        draft.overlays.push({
          id,
          mediaId: item.id,
          start: Math.round(start * 1000) / 1000,
          in: 0,
          out: item.type === 'image' ? dur : item.duration ?? dur,
          x: 0.76,
          y: 0.26,
          width: Math.round(boxW * 1000) / 1000,
          height: Math.round(boxH * 1000) / 1000,
          opacity: 1,
          borderRadius: 16,
          volume: 0,
          muted: true,
          fadeIn: 0.2,
          fadeOut: 0.2,
          track: 0,
        });
      });
      set({ selection: { kind: 'overlay', id } });
    },

    addTitle: (preset, startTime) => {
      const { project, currentTime } = get();
      if (!project) return;
      const id = makeId('t');
      const start = Math.round(Math.max(0, startTime ?? currentTime) * 1000) / 1000;
      const dur = preset && preset.end !== undefined && preset.start !== undefined
        ? Math.max(0.5, preset.end - preset.start)
        : 3.5;

      const title: TitleItem = {
        id,
        text: 'Your Title Here',
        start,
        end: Math.round((start + dur) * 1000) / 1000,
        x: 0.5,
        y: 0.82,
        size: 0.085,
        color: '#ffffff',
        fontFamily: 'Inter',
        fontWeight: 800,
        align: 'center',
        shadow: true,
        animation: 'fade',
        animationDuration: 0.3,
        ...preset,
      };
      title.id = id;
      title.start = start;
      title.end = Math.round((start + dur) * 1000) / 1000;

      get().mutateProject((draft) => {
        draft.titles.push(title);
      });
      set({ selection: { kind: 'title', id } });
    },

    updateClip: (id, patch, recordHistory = true) => {
      get().mutateProject((draft) => {
        const idx = draft.clips.findIndex((c) => c.id === id);
        if (idx === -1) return;
        draft.clips[idx] = { ...draft.clips[idx], ...patch };
        draft.clips.sort((a, b) => a.start - b.start);
      }, recordHistory);
    },

    updateAudioClip: (id, patch, recordHistory = true) => {
      get().mutateProject((draft) => {
        const idx = draft.audio.findIndex((a) => a.id === id);
        if (idx === -1) return;
        draft.audio[idx] = { ...draft.audio[idx], ...patch };
      }, recordHistory);
    },

    updateTitle: (id, patch, recordHistory = true) => {
      get().mutateProject((draft) => {
        const idx = draft.titles.findIndex((t) => t.id === id);
        if (idx === -1) return;
        draft.titles[idx] = { ...draft.titles[idx], ...patch };
      }, recordHistory);
    },

    updateOverlay: (id, patch, recordHistory = true) => {
      get().mutateProject((draft) => {
        if (!draft.overlays) return;
        const idx = draft.overlays.findIndex((o) => o.id === id);
        if (idx === -1) return;
        draft.overlays[idx] = { ...draft.overlays[idx], ...patch };
      }, recordHistory);
    },

    splitAtTime: (time, target) => {
      const { project, selection, media } = get();
      if (!project) return;
      const MIN_PART = 0.08;
      const sel = target ?? selection;
      let didSplit = false;

      get().mutateProject((draft) => {
        const trySplitClip = (clip: Clip): boolean => {
          const end = getClipEnd(clip);
          if (time <= clip.start + MIN_PART || time >= end - MIN_PART) return false;
          const m = media.find((x) => x.id === clip.mediaId);
          const speed = getClipSpeed(clip);
          const localTime = time - clip.start;
          const splitSource = clip.in + localTime * speed;

          const leftClip: Clip = {
            ...structuredClone(clip),
            out: m?.type === 'image' ? localTime * speed : Math.round(splitSource * 10000) / 10000,
            fadeOut: 0,
          };
          const rightClip: Clip = {
            ...structuredClone(clip),
            id: makeId('c'),
            start: Math.round(time * 10000) / 10000,
            in: m?.type === 'image' ? 0 : Math.round(splitSource * 10000) / 10000,
            out: m?.type === 'image' ? Math.max(MIN_PART, clip.out - localTime * speed) : clip.out,
            fadeIn: 0,
            transitionIn: undefined,
          };

          const idx = draft.clips.findIndex((c) => c.id === clip.id);
          draft.clips.splice(idx, 1, leftClip, rightClip);
          set({ selection: { kind: 'clip', id: rightClip.id } });
          return true;
        };

        const trySplitAudio = (a: AudioClip): boolean => {
          const end = getClipEnd(a);
          if (time <= a.start + MIN_PART || time >= end - MIN_PART) return false;
          const speed = getClipSpeed(a);
          const splitSource = Math.round((a.in + (time - a.start) * speed) * 10000) / 10000;
          const left: AudioClip = { ...structuredClone(a), out: splitSource, fadeOut: 0 };
          const right: AudioClip = {
            ...structuredClone(a),
            id: makeId('a'),
            start: Math.round(time * 10000) / 10000,
            in: splitSource,
            fadeIn: 0,
          };
          const idx = draft.audio.findIndex((x) => x.id === a.id);
          draft.audio.splice(idx, 1, left, right);
          set({ selection: { kind: 'audio', id: right.id } });
          return true;
        };

        const trySplitTitle = (t: TitleItem): boolean => {
          if (time <= t.start + MIN_PART || time >= t.end - MIN_PART) return false;
          const cut = Math.round(time * 10000) / 10000;
          const left: TitleItem = { ...structuredClone(t), end: cut };
          const right: TitleItem = { ...structuredClone(t), id: makeId('t'), start: cut };
          const idx = draft.titles.findIndex((x) => x.id === t.id);
          draft.titles.splice(idx, 1, left, right);
          set({ selection: { kind: 'title', id: right.id } });
          return true;
        };

        const trySplitOverlay = (ov: OverlayClip): boolean => {
          if (!draft.overlays) return false;
          const end = getClipEnd(ov);
          if (time <= ov.start + MIN_PART || time >= end - MIN_PART) return false;
          const m = media.find((x) => x.id === ov.mediaId);
          const speed = getClipSpeed(ov);
          const localTime = time - ov.start;
          const splitSource = Math.round((ov.in + localTime * speed) * 10000) / 10000;
          const left: OverlayClip = {
            ...structuredClone(ov),
            out: m?.type === 'image' ? localTime * speed : splitSource,
            fadeOut: 0,
          };
          const right: OverlayClip = {
            ...structuredClone(ov),
            id: makeId('ov'),
            start: Math.round(time * 10000) / 10000,
            in: m?.type === 'image' ? 0 : splitSource,
            out: m?.type === 'image' ? Math.max(MIN_PART, ov.out - localTime * speed) : ov.out,
            fadeIn: 0,
          };
          const idx = draft.overlays.findIndex((x) => x.id === ov.id);
          draft.overlays.splice(idx, 1, left, right);
          set({ selection: { kind: 'overlay', id: right.id } });
          return true;
        };

        if (sel) {
          if (sel.kind === 'clip') {
            const c = draft.clips.find((x) => x.id === sel.id);
            if (c) didSplit = trySplitClip(c);
          } else if (sel.kind === 'audio') {
            const a = draft.audio.find((x) => x.id === sel.id);
            if (a) didSplit = trySplitAudio(a);
          } else if (sel.kind === 'title') {
            const t = draft.titles.find((x) => x.id === sel.id);
            if (t) didSplit = trySplitTitle(t);
          } else if (sel.kind === 'overlay') {
            const o = draft.overlays?.find((x) => x.id === sel.id);
            if (o) didSplit = trySplitOverlay(o);
          }
        }

        // If selected item wasn't under playhead, split whatever main clip is under playhead
        if (!didSplit) {
          const clipUnder = draft.clips.find((c) => time > c.start + MIN_PART && time < getClipEnd(c) - MIN_PART);
          if (clipUnder) {
            didSplit = trySplitClip(clipUnder);
          }
        }
      });

      if (!didSplit) {
        get().notify('Move playhead inside a clip to split', 'info');
      }
    },

    deleteSelected: (ripple = false) => {
      const { selection, project, rippleMode } = get();
      if (!selection || !project) return;
      const doRipple = ripple || rippleMode;

      get().mutateProject((draft) => {
        if (selection.kind === 'clip') {
          const idx = draft.clips.findIndex((c) => c.id === selection.id);
          if (idx === -1) return;
          const removed = draft.clips[idx];
          const removedDur = getClipDuration(removed);
          draft.clips.splice(idx, 1);
          if (doRipple) {
            for (const c of draft.clips) {
              if (c.start >= removed.start) {
                c.start = Math.max(0, Math.round((c.start - removedDur) * 10000) / 10000);
              }
            }
          }
        } else if (selection.kind === 'audio') {
          draft.audio = draft.audio.filter((a) => a.id !== selection.id);
        } else if (selection.kind === 'title') {
          draft.titles = draft.titles.filter((t) => t.id !== selection.id);
        } else if (selection.kind === 'overlay' && draft.overlays) {
          draft.overlays = draft.overlays.filter((o) => o.id !== selection.id);
        }
      });
      set({ selection: null });
    },

    duplicateSelected: () => {
      const { selection, project } = get();
      if (!selection || !project) return;

      get().mutateProject((draft) => {
        if (selection.kind === 'clip') {
          const orig = draft.clips.find((c) => c.id === selection.id);
          if (!orig) return;
          const dur = getClipDuration(orig);
          const id = makeId('c');
          const resolved = resolveMainTrackPosition(draft.clips, id, getClipEnd(orig), dur);
          draft.clips.push({ ...structuredClone(orig), id, start: Math.round(resolved * 1000) / 1000 });
          draft.clips.sort((a, b) => a.start - b.start);
          set({ selection: { kind: 'clip', id } });
        } else if (selection.kind === 'audio') {
          const orig = draft.audio.find((a) => a.id === selection.id);
          if (!orig) return;
          const id = makeId('a');
          draft.audio.push({
            ...structuredClone(orig),
            id,
            start: Math.round(getClipEnd(orig) * 1000) / 1000,
          });
          set({ selection: { kind: 'audio', id } });
        } else if (selection.kind === 'title') {
          const orig = draft.titles.find((t) => t.id === selection.id);
          if (!orig) return;
          const id = makeId('t');
          const dur = orig.end - orig.start;
          draft.titles.push({
            ...structuredClone(orig),
            id,
            start: Math.round(orig.end * 1000) / 1000,
            end: Math.round((orig.end + dur) * 1000) / 1000,
          });
          set({ selection: { kind: 'title', id } });
        } else if (selection.kind === 'overlay' && draft.overlays) {
          const orig = draft.overlays.find((o) => o.id === selection.id);
          if (!orig) return;
          const id = makeId('ov');
          draft.overlays.push({
            ...structuredClone(orig),
            id,
            start: Math.round(getClipEnd(orig) * 1000) / 1000,
          });
          set({ selection: { kind: 'overlay', id } });
        }
      });
    },

    detachAudioFromClip: (clipId) => {
      const { project, media } = get();
      if (!project) return;
      const clip = project.clips.find((c) => c.id === clipId);
      if (!clip) return;
      const m = media.find((x) => x.id === clip.mediaId);
      if (!m || !m.hasAudio) {
        get().notify('Selected clip has no audio to detach', 'info');
        return;
      }
      const audioId = makeId('a');
      get().mutateProject((draft) => {
        const target = draft.clips.find((c) => c.id === clipId);
        if (!target) return;
        const vol = target.volume;
        target.volume = 0;
        target.muted = true;
        draft.audio.push({
          id: audioId,
          mediaId: target.mediaId,
          start: target.start,
          in: target.in,
          out: target.out,
          volume: vol > 0 ? vol : 1,
          fadeIn: target.fadeIn,
          fadeOut: target.fadeOut,
          speed: target.speed,
          track: 0,
        });
      });
      set({ selection: { kind: 'audio', id: audioId } });
      get().notify('Audio detached to Audio Track 1', 'success');
    },

    addMarker: (time, label, color = '#f59e0b') => {
      const t = Math.round(Math.max(0, time ?? get().currentTime) * 1000) / 1000;
      get().mutateProject((draft) => {
        if (!draft.markers) draft.markers = [];
        const num = draft.markers.length + 1;
        const marker: TimelineMarker = {
          id: makeId('m'),
          time: t,
          label: label ?? `Marker ${num}`,
          color,
        };
        draft.markers.push(marker);
        draft.markers.sort((a, b) => a.time - b.time);
      });
    },

    deleteMarker: (id) => {
      get().mutateProject((draft) => {
        if (!draft.markers) return;
        draft.markers = draft.markers.filter((m) => m.id !== id);
      });
    },

    setCurrentTime: (t) => set({ currentTime: Math.max(0, t) }),
    setIsPlaying: (playing) => set({ isPlaying: playing }),
    togglePlay: () => {
      const { isPlaying, currentTime, project } = get();
      if (!project) return;
      const total = getProjectDuration(project);
      if (!isPlaying && total > 0 && currentTime >= total - 0.03) {
        set({ currentTime: 0, isPlaying: true });
      } else {
        set({ isPlaying: !isPlaying });
      }
    },
    setPlaybackRate: (rate) => set({ playbackRate: rate }),
    setLoopPlayback: (loop) => set({ loopPlayback: loop }),
    setMasterVolume: (vol) => set({ masterVolume: Math.max(0, Math.min(1, vol)) }),
    toggleMasterMute: () => set((s) => ({ masterMuted: !s.masterMuted })),
    setSelection: (sel) => set({ selection: sel }),
    setActiveTool: (tool) => set({ activeTool: tool }),
    setSidebarTab: (tab) => set({ sidebarTab: tab }),
    toggleSnapping: () => set((s) => ({ snapping: !s.snapping })),
    toggleRippleMode: () => set((s) => ({ rippleMode: !s.rippleMode })),
    setZoom: (z) => set({ zoom: Math.max(10, Math.min(400, z)) }),
    toggleSafeZones: () => set((s) => ({ showSafeZones: !s.showSafeZones })),
    toggleTrackMute: (key) =>
      set((s) => ({ trackMutes: { ...s.trackMutes, [key]: !s.trackMutes[key] } })),
    toggleTrackSolo: (key) =>
      set((s) => ({ trackSolos: { ...s.trackSolos, [key]: !s.trackSolos[key] } })),
    setExportModalOpen: (open) => {
      set({ exportModalOpen: open });
      if (open) void get().refreshProjectExports();
    },
    setShortcutsModalOpen: (open) => set({ shortcutsModalOpen: open }),
    setProjectModalOpen: (open) => set({ projectModalOpen: open }),

    refreshProjectExports: async () => {
      const { project } = get();
      if (!project) return;
      try {
        const list = await api.listProjectExports(project.id);
        set({ exports: list });
      } catch {
        // ignore
      }
    },

    triggerExport: async () => {
      const { project } = get();
      if (!project) return;
      // Ensure latest edits are persisted before snapshotting export!
      await get().flushSave(false);
      if (getProjectDuration(project) <= 0) {
        get().notify('Add at least one clip, audio track, or title before exporting', 'error');
        return;
      }
      try {
        const job = await api.startExport(project.id);
        set((s) => ({
          exports: [job, ...s.exports.filter((e) => e.id !== job.id)],
          activeExportId: job.id,
        }));
      } catch (err) {
        get().notify(err instanceof Error ? err.message : 'Failed to start export', 'error');
      }
    },

    pollExport: async (id) => {
      try {
        const job = await api.getExport(id);
        set((s) => ({
          exports: s.exports.map((e) => (e.id === job.id ? job : e)),
        }));
        return job;
      } catch {
        return null;
      }
    },

    cancelExportJob: async (id) => {
      try {
        const job = await api.cancelExport(id);
        set((s) => ({
          exports: s.exports.map((e) => (e.id === job.id ? job : e)),
        }));
        get().notify('Export cancelled', 'info');
      } catch (err) {
        get().notify(err instanceof Error ? err.message : 'Could not cancel export', 'error');
      }
    },
  };
});
