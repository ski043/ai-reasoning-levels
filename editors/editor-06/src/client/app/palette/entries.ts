// Everything the command search can find: commands, what the library offers, settings, places in the video and files.
import { Clapperboard, Clock, FileAudio, FileVideo, Flag, FlagTriangleRight, Image, Ratio, Timer, Type, ZoomIn, type LucideIcon } from 'lucide-react';
import { projectDuration } from '@shared/timing';
import { addToTimeline, seekTo } from '../../edit/actions';
import { commands, commandTitle, getCommand, type Command } from '../../edit/commands';
import { chapterTime } from '../../edit/srt';
import { FORMATS, FRAME_RATES, setFps } from '../../edit/ops';
import { commit, getMedia, getProject, mediaList, notify, select, selectMarker, setUi, useEditor } from '../../state/store';
import { formatDuration, parseTimecode } from '../../ui';
import { loadOverview } from '../projects/overview';
import { go } from '../route';
import { interfaceScale, SCALES } from '../settings/scale';
import { changeFormat } from '../topbar/FormatMenu';
import { fpsText, percentText } from '../words';
import type { Entry } from './entry';
import { match } from './fuzzy';
import { inspectorSettings } from './inspector';
import { THINGS, things } from './things';
import { tracks } from './tracks';

/** What people call things in other programs, or look for when they do not know the name. */
const ALSO: Record<string, string> = {
  split: 'cut razor blade divide', 'split-all': 'cut razor blade divide', 'trim-start': 'ripple cut beginning remove before', 'trim-end': 'ripple cut ending remove after', delete: 'remove ripple',
  'delete-other': 'remove lift', 'close-gaps': 'black holes ripple empty', 'range-delete': 'extract remove section', 'range-in': 'mark range selection', 'range-out': 'mark range selection', 'range-clear': 'mark range', 'range-selection': 'mark range',
  copy: 'effects attributes', 'paste-attributes': 'copy effects look colour color style settings same', 'save-as-file': 'package backup archive move other computer rushes', 'open-file': 'package import backup rushes', storage: 'disk space room free delete exports clean up',
  'detach-audio': 'separate sound extract unlink',
  'reattach-audio': 'sync sound', freeze: 'still photo hold stop', reverse: 'backwards rewind', toggle: 'disable enable hide mute', 'add-title': 'text caption lower third heading', captions: 'subtitles srt transcript',
  'add-transition': 'dissolve fade crossfade wipe', 'add-marker': 'note bookmark', 'add-chapter': 'youtube timestamp chapters', record: 'voiceover microphone narration', import: 'open upload add media file photo music', export: 'render save video share download file mp4 mov gif animated mp3 wav podcast audio sound only shorts youtube',
  exports: 'rendered download mp4 mp3 wav gif', 'project-settings': 'resolution fps background sequence', versions: 'backup restore earlier history autosave', projects: 'open library files home', shortcuts: 'hotkeys keys', preferences: 'settings options', help: 'help manual guide learn tutorial',
  snapping: 'snap align', magnet: 'ripple magnetic', linked: 'group', 'zoom-fit': 'fit see everything', 'full-screen': 'presentation maximise', play: 'start stop', link: 'group', unlink: 'ungroup', 'duplicate-project': 'copy', 'new-project': 'create start',
  'tool-blade': 'razor cut', undo: 'back revert', redo: 'again', loop: 'repeat', mute: 'silence sound', 'toggle-inspector': 'properties sidebar right', 'toggle-library': 'media sidebar left browser', save: 'store keep',
  guides: 'safe area grid thirds overlay', 'viewer-fit': 'zoom', 'viewer-100': 'zoom actual size', snapshot: 'screenshot still export frame thumbnail png', crop: 'cut edges trim picture zoom', 'fit-frame': 'letterbox contain scale', 'fill-frame': 'cover scale zoom',
  'flip-sideways': 'mirror horizontal', 'flip-upside-down': 'mirror vertical', 'quarter-turn': 'orientation', 'reset-placement': 'transform default', compare: 'before after original', 'mute-items': 'silence', 'normalise-volume': 'normalize loudness level gain',
  'remove-silences': 'pauses jump cut dead air quiet', 'detect-beats': 'rhythm music markers bpm', 'clip-speed': 'slow motion fast timelapse duration ramp', 'replace-media': 'swap relink footage', 'rename-item': 'label name', skim: 'skimming hover scrub',
  'panel-audio': 'music sound effects', 'panel-captions': 'subtitles srt vtt file import export download', 'panel-shapes': 'arrow rectangle circle emoji', 'panel-effects': 'filters colour grade lut looks', 'panel-transitions': 'dissolve wipe', 'range-play': 'preview',
};

const LINE_UP = 'Select the recording or the clip on top first';
/** What a command waits for, where that is not obvious. */
const NEEDS: Record<string, string> = {
  'media-append': 'Choose a file first', 'media-insert': 'Choose a file first', 'media-overwrite': 'Choose a file first', 'media-connect': 'Choose a file first',
  'paste-attributes': 'Copy an item first', 'line-up': LINE_UP, 'line-up-link': LINE_UP, 'add-transition': 'Needs two clips', split: 'Nothing under the playhead', 'extend-edge': 'Click an edge first',
  'range-delete': 'Set in and out points first', 'range-keep': 'Set in and out points first',
};

const ofCommand = (c: Command): Entry => ({
  id: c.id, label: commandTitle(c), group: c.group, also: `${c.title} ${ALSO[c.id] ?? ''} ${c.words ?? ''}`, keys: c.keys.length ? c.keys : undefined, icon: c.icon, checked: c.checked?.(), opens: c.id.startsWith('panel-') || c.id === 'deleted', disabled: !c.enabled(), needs: NEEDS[c.id], run: () => { if (c.enabled()) c.run(); },
});

/** Its ratio and lines, as in the choice of a size, and what people call the shape. */
const shapeWords = (r: number) => (r < 0.6 ? 'vertical portrait upright tall phone' : r < 1 ? 'vertical portrait upright instagram' : r > 1 ? 'landscape horizontal wide' : 'instagram');
const wordsOfFormat = (f: (typeof FORMATS)[number]) => `format aspect ratio resolution ${f.hint} ${shapeWords(f.width / f.height)}`;

function settings(): Entry[] {
  const p = getProject(), { ui } = useEditor.getState(), scale = interfaceScale.get();
  return [
    ...(p ? FORMATS.map((f): Entry => ({ id: `format-${f.id}`, label: `Change size to ${f.label}`, group: 'Settings', also: wordsOfFormat(f), detail: `${f.width} × ${f.height}`, icon: Ratio, checked: p.width === f.width && p.height === f.height, run: () => changeFormat(f.width, f.height) })) : []),
    ...(p ? FRAME_RATES.map((v): Entry => ({ id: `fps-${v}`, label: `Change frame rate to ${fpsText(v)}`, group: 'Settings', also: 'frames per second', icon: Clapperboard, checked: p.fps === v, run: () => { commit('Change frame rate', (x, ctx) => setFps(x, ctx, v)); } })) : []),
    ...SCALES.map((v): Entry => ({ id: `scale-${v}`, label: `Interface size ${percentText(v)}`, group: 'Settings', also: 'bigger smaller text zoom larger font', icon: ZoomIn, checked: scale === v, run: () => interfaceScale.set(v) })),
    ...[2, 4, 6, 10].map((v): Entry => ({ id: `photos-${v}`, label: `New pictures last ${v} seconds`, group: 'Settings', also: 'photo image duration length default', icon: Timer, checked: ui.imageLength === v, run: () => setUi({ imageLength: v }) })),
  ];
}

const ICONS: Record<string, LucideIcon> = { video: FileVideo, audio: FileAudio, image: Image };

function places(): Entry[] {
  const p = getProject();
  if (!p) return [];
  return [
    ...(p.markers ?? []).map((m): Entry => ({ id: `marker-${m.id}`, label: m.name || (m.chapter ? 'Chapter' : 'Marker'), group: 'Markers', detail: formatDuration(m.t), icon: m.chapter ? FlagTriangleRight : Flag, run: () => { seekTo(m.t); selectMarker(m.id); } })),
    ...p.titles.map((t): Entry => ({ id: `title-${t.id}`, label: t.text.trim().replace(/\s+/g, ' ') || 'Empty title', group: t.caption ? 'Captions' : 'Titles', detail: formatDuration(t.start), icon: Type, run: () => { seekTo(t.start + Math.min(0.5, (t.end - t.start) / 2)); select([t.id], { linked: false }); } })),
  ];
}

const files = (): Entry[] => mediaList().map((m) => ({
  id: `media-${m.id}`, label: m.name, group: 'Add to the timeline', detail: m.duration && m.type !== 'image' ? formatDuration(m.duration) : 'Picture', icon: ICONS[m.type], run: () => { if (getMedia(m.id)) addToTimeline([m.id]); },
}));

/** Other projects, once the server has answered. */
export async function otherProjects(): Promise<Entry[]> {
  const open = getProject()?.id, list = await loadOverview().catch(() => []);
  return list.filter((p) => p.id !== open).map((p) => ({ id: `project-${p.id}`, label: p.name || 'Untitled', group: 'Open project', detail: formatDuration(p.duration), icon: Clapperboard, run: () => { void go({ view: 'project', id: p.id }); } }));
}

/** "1:23", "95s" or "1m20s" typed into the search: a place in the video. `beyond`: the video is not that long. */
export function timeEntry(query: string): (Entry & { beyond: boolean }) | null {
  const p = getProject(), text = query.trim();
  if (!p || !/^\d/.test(text) || !/[:.]|\d[hmsf]$/.test(text)) return null;
  const frame = parseTimecode(text, p.fps);
  if (frame === null) return null;
  const wanted = frame / p.fps, end = projectDuration(p), t = Math.min(wanted, end);
  return { id: 'go-to-time', label: `Go to ${chapterTime(t)}`, group: 'Go to', icon: Timer, opens: true, beyond: wanted > end, run: () => seekTo(t) };
}

/** The field below the picture takes a time as well. */
const goToTime = (): Entry[] => (getProject() ? [{
  id: 'type-time', label: 'Go to a time', group: 'Go to', also: 'timecode jump position seconds minute playhead', icon: Clock, opens: true,
  run: () => requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-label="Position of the playhead"]')?.focus()),
}] : []);

/** Commands that make no sense in the search itself. */
const HIDDEN = new Set(['commands', 'cancel']);
export const collect = (): Entry[] => [
  ...commands().filter((c) => !HIDDEN.has(c.id)).map(ofCommand), ...goToTime(), ...inspectorSettings(), ...things(), ...tracks(), ...places(), ...settings(), ...files(),
];

export interface Found extends Entry { marks: number[] }
/** What the video consists of. Its words were written by people, so the name of the group is not one of them. */
const PLACES = new Set(['Markers', 'Titles', 'Captions', 'Add to the timeline', 'Open project']);
/** Only listed when searched for, and a few of a kind at a time. */
const MANY = new Set<string>([...PLACES, ...THINGS, 'Track']);
const ONLY_SEARCHED = new Set([...MANY, 'Settings', 'Setting of a clip', 'Setting of the video']);
const MOST = 60, OF_A_KIND = 6;
/** How much worse something that only leads to a place may fit and still come before what changes the video. */
const OPENS = 13;
const RATIO = /^\d+:\d+$/;

/** Best first. Things that can be done now come before those that cannot, and used ones before others. */
export function search(all: readonly Entry[], query: string, recent: readonly string[]): Found[] {
  const direct = timeEntry(query), counts = new Map<string, number>();
  const hits = all.flatMap((e) => {
    const hit = match(query, e.label, `${e.also ?? ''} ${PLACES.has(e.group) ? '' : e.group}`);
    if (!hit) return [];
    const used = recent.indexOf(e.id);
    return [{ e, marks: hit.marks, score: hit.score + (used < 0 ? 0 : 12 - used) - (e.disabled ? 30 : 0) + (e.opens ? OPENS : 0) - (PLACES.has(e.group) ? 8 : MANY.has(e.group) ? 12 : 0) }];
  }).sort((a, b) => b.score - a.score);
  // A long transcript or forty sounds must not push everything else out.
  const shown = hits.filter(({ e }) => { if (!MANY.has(e.group)) return true; const n = (counts.get(e.group) ?? 0) + 1; counts.set(e.group, n); return n <= OF_A_KIND; });
  const rest = shown.slice(0, MOST).map(({ e, marks }): Found => ({ ...e, marks }));
  if (!direct) return rest;
  // "9:16" is a size as well, and only that when the video is not so long.
  const size = direct.beyond && RATIO.test(query.trim()) && rest[0]?.id.startsWith('format-');
  return size ? [...rest, { ...direct, marks: [] }] : [{ ...direct, marks: [] }, ...rest];
}

const START = ['import', 'add-title', 'split', 'captions', 'export'];
/** Without a search: what was used last, then all commands in their groups. */
export function overview(all: readonly Entry[], recent: readonly string[]): Found[] {
  const byId = new Map(all.map((e) => [e.id, e])), used = recent.flatMap((id) => byId.get(id) ?? []).slice(0, 5);
  const first = used.length ? used.map((e) => ({ ...e, group: 'Used lately' })) : START.flatMap((id) => (getCommand(id) && byId.get(id)) || []).map((e) => ({ ...e, group: 'Often needed' }));
  const top = new Set(first.map((e) => e.id));
  return [...first, ...all.filter((e) => !ONLY_SEARCHED.has(e.group) && !top.has(e.id))].map((e) => ({ ...e, marks: [] }));
}
