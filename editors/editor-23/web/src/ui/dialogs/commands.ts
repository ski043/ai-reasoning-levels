// Everything the app can do, as one searchable list for the command palette.
import * as cmd from '../../timeline/commands.ts';
import { useEditor } from '../../state/store.ts';
import { SFX } from '../../../../shared/sfx.ts';
import { TRANSITION_TYPES } from '../../../../shared/types.ts';
import { ALT, MOD, SHIFT, DEL } from '../platform.ts';
import { addTitle, applyTransition, setCanvas } from '../edit.ts';
import { chooseAndImport } from '../upload.ts';
import { openDialog, openRecorder, openTab, useUi } from '../uiStore.ts';
import { TITLE_PRESETS } from '../library/titlePresets.ts';
import { placeLowTitle } from '../library/titlePlace.ts';
import { TRANSITION_LABELS } from '../library/transitionPreview.ts';
import { transitionDuration } from '../library/TransitionsTab.tsx';
import { addBuiltInSound } from '../library/AudioTab.tsx';
import { FORMATS } from '../top/FormatMenu.tsx';
import { openProjects } from '../top/ProjectsDialog.tsx';
import { toggleFullscreen } from '../preview/Transport.tsx';
import { frameToLibrary, saveFrame } from '../preview/snapshot.ts';
import { alternatePunch, copySettings, openPasteSettings, removeAllPunches, syncBySound, syncChoice, togglePunch } from '../inspector/actions.ts';
import { addAllInOrder } from '../library/addFiles.ts';
import { openTidy } from './TidyDialog.tsx';
import * as clip from '../common/clipActions.ts';
import { matchLoudness, removeLoudness } from '../common/loudness.ts';
import { makeVersion } from '../preview/reframe.ts';
import { downloadBlob, importSrtFile, safeFileName, toSrt } from '../srt.ts';
import { pickFiles } from '../upload.ts';
import { savePref } from '../prefs.ts';

export interface Command {
  id: string;
  group: string;
  label: string;
  keys?: string;
  /** extra words the search finds it by */
  words?: string;
  /** shown only once the user types */
  deep?: boolean;
  run(): unknown;
}

const editor = () => useEditor.getState();

/** the captions panel opens with its transcript, also when it is already on screen */
function editByText() {
  savePref('captionView', 'text');
  if (useUi.getState().tab === 'captions') openTab('media');
  setTimeout(() => openTab('captions'), 0);
}

async function importSrt() {
  const [file] = await pickFiles('.srt,application/x-subrip', false);
  if (file) await importSrtFile(file);
}

function exportSrt() {
  const { project, toast } = editor();
  const captions = [...(project?.captions ?? [])].sort((a, b) => a.start - b.start);
  if (!project || !captions.length) return toast('There are no captions yet. Make them or import an .srt file first.');
  downloadBlob(`${safeFileName(project.name)}.srt`, new Blob([toSrt(captions)], { type: 'text/plain' }));
}

/** the project panel with one of its sections open and in view */
function showProjectSection(title: string) {
  editor().select([]);
  setTimeout(() => {
    const head = [...document.querySelectorAll<HTMLButtonElement>('.section-title')].find((b) => b.textContent?.trim() === title);
    if (head?.getAttribute('aria-expanded') === 'false') head.click();
    setTimeout(() => head?.closest('section')?.scrollIntoView({ block: 'nearest' }), 0);
  }, 60);
}

function duck(on: boolean) {
  const { project, apply, toast } = editor();
  if (!project) return;
  apply(on ? 'Duck music' : 'Stop ducking', (d) => void (d.ducking = { amount: project.ducking?.amount ?? 0.7, enabled: on }));
  toast(on ? 'Music is lowered while someone speaks.' : 'Music keeps its level.', 'success');
}

function syncSelection() {
  const { project, selection, toast } = editor();
  const choice = project && syncChoice(project, selection);
  if (!choice) return toast('Select the video clips and the separate recording on the timeline, then run this again.');
  void syncBySound(choice.videos, choice.soundId, choice.soundItem);
}

export function commands(): Command[] {
  const list: Command[] = [];
  const add = (group: string, label: string, run: () => unknown, extra: Partial<Command> = {}) =>
    list.push({ id: `${group}:${label}`, group, label, run, ...extra });

  add('Project', 'Export video', () => openDialog('export'), { keys: `${MOD}E`, words: 'render download mp4 youtube' });
  add('Project', 'Import media', () => void chooseAndImport(), { words: 'upload file open add video audio image' });
  add('Project', 'Open or create a project', () => openDialog('projects'), { words: 'new project switch duplicate delete' });
  add('Project', 'Version history', () => editor().set({ historyOpen: true }), { words: 'restore earlier undo back backup recover' });
  add('Project', 'Finished exports', () => openProjects('exports'), { words: 'download rendered mp4 list all' });
  add('Project', 'Recently deleted', () => openProjects('deleted'), { words: 'trash bin restore project recover undelete' });
  add('Project', 'Save now', () => void editor().flush(), { keys: `${MOD}S` });
  add('Project', 'Keyboard shortcuts', () => openDialog('shortcuts'), { keys: '?', words: 'help keys' });

  add('Edit', 'Split at the playhead', () => cmd.splitAtPlayhead(false), { keys: 'S', words: 'cut blade' });
  add('Edit', 'Split every track at the playhead', () => cmd.splitAtPlayhead(true), { keys: `${SHIFT}S` });
  add('Edit', 'Trim the start to the playhead', () => cmd.trimToPlayhead('start'), { keys: 'Q' });
  add('Edit', 'Trim the end to the playhead', () => cmd.trimToPlayhead('end'), { keys: 'W' });
  add('Edit', 'Delete and close the gap', () => cmd.deleteSelection(true), { keys: DEL, words: 'remove ripple' });
  add('Edit', 'Delete and leave the gap', () => cmd.deleteSelection(false), { keys: `${SHIFT}${DEL}`, words: 'lift' });
  add('Edit', 'Undo', () => editor().undo(), { keys: `${MOD}Z` });
  add('Edit', 'Redo', () => editor().redo(), { keys: `${SHIFT}${MOD}Z` });
  add('Edit', 'Duplicate', cmd.duplicateSelection, { keys: `${MOD}D`, words: 'copy' });
  add('Edit', 'Select all', cmd.selectAll, { keys: `${MOD}A` });
  add('Edit', 'Close all gaps on the main track', cmd.closeMainGaps);

  add('Clip', 'Freeze frame', () => void cmd.freezeFrame(), { keys: `${SHIFT}F`, words: 'still hold pause' });
  add('Clip', 'Detach audio', () => cmd.detachSelectedAudio(), { keys: `${SHIFT}A` });
  add('Clip', 'Mute or unmute', () => cmd.toggleMute(), { keys: `${SHIFT}D`, words: 'silence volume' });
  for (const speed of [0.25, 0.5, 1, 1.5, 2, 4]) add('Clip', `Speed ${speed}×`, () => cmd.setClipSpeed(speed), { words: 'slow motion fast', deep: speed !== 0.5 && speed !== 2 });

  add('Add', 'Title', () => cmd.addTitleAtPlayhead(), { keys: 'T', words: 'text' });
  for (const p of TITLE_PRESETS) {
    // lower thirds keep clear of the captions, as when added from the Titles tab
    add('Add', `Title: ${p.name}`, () => {
      const { project, playhead } = editor();
      return addTitle(p.low && project ? placeLowTitle(p.title, project, playhead) : p.title);
    }, { words: `text ${p.category}`, deep: true });
  }
  add('Add', 'Marker', () => cmd.toggleMarker(), { keys: 'M', words: 'chapter' });
  add('Add', 'Automatic captions', () => openTab('captions'), { words: 'subtitles transcribe speech' });
  add('Add', 'Record a voice-over', () => openRecorder('voice'), { words: 'microphone narration' });
  add('Add', 'Record the screen', () => openRecorder('screen'), { words: 'capture screencast' });
  add('Add', 'Record the camera', () => openRecorder('camera'), { words: 'webcam' });
  add('Add', 'Record screen and camera', () => openRecorder('both'), { words: 'webcam capture picture in picture' });
  for (const s of SFX) add('Add', `${s.group === 'Music' ? 'Music' : 'Sound'}: ${s.label}`, () => void addBuiltInSound(s.id), { words: `sound effect sfx ${s.group}`, deep: true });

  add('Edit', 'Cut silences', openTidy, { words: 'tidy up pauses jump cut dead air remove quiet' });
  add('Edit', 'Remove filler words', openTidy, { words: 'tidy up um uh erm like' });
  add('Edit', 'Edit by text', editByText, { words: 'transcript cut words script' });
  add('Edit', 'Set the in point', () => cmd.setInPoint(), { keys: 'I', words: 'mark range export part', deep: true });
  add('Edit', 'Set the out point', () => cmd.setOutPoint(), { keys: 'O', words: 'mark range export part', deep: true });
  add('Edit', 'Clear the in and out points', () => cmd.clearRange(), { words: 'mark range', deep: true });
  add('Add', 'All footage in order', addAllInOrder, { words: 'timeline every clip rough cut' });

  add('Captions', 'Import an SRT file', () => void importSrt(), { words: 'subtitles upload srt' });
  add('Captions', 'Download captions as SRT', exportSrt, { words: 'subtitles export srt file youtube' });

  add('Sound', 'Fill the video with the music', () => cmd.fillVideoWithMusic(), { words: 'loop repeat fit length background bed' });
  add('Sound', 'Match YouTube loudness (-14 LUFS)', () => {
    showProjectSection('Sound');
    void matchLoudness();
  }, { words: 'normalize lufs volume level master' });
  if (editor().project?.loudness) add('Sound', 'Stop matching loudness', removeLoudness, { words: 'lufs off' });
  const ducking = !!editor().project?.ducking?.enabled;
  add('Sound', ducking ? 'Stop lowering music under speech' : 'Lower music under speech', () => duck(!ducking), { words: 'duck ducking volume voice' });
  add('Sound', 'Sync by sound', syncSelection, { words: 'microphone recorder separate audio align camera' });
  add('Sound', 'Normalize volume', clip.normalizeVolume, { words: 'level loudest peak louder quieter' });
  add('Sound', 'Enhance voice on or off', clip.enhanceVoice, { words: 'clean up speech clearer' });
  add('Sound', 'Reduce background noise on or off', clip.reduceNoise, { words: 'denoise hiss hum' });

  add('Clip', 'Punch in on or off', () => togglePunch(), { keys: 'U', words: 'zoom crop jump cut closer' });
  add('Clip', 'Alternate punch-in on every other cut', alternatePunch, { words: 'zoom jump cut' });
  add('Clip', 'Remove all punch-ins', removeAllPunches, { words: 'zoom', deep: true });
  add('Clip', 'Fill the frame', () => clip.fitPicture('cover'), { words: 'cover crop black bars vertical' });
  add('Clip', 'Show the whole picture', () => clip.fitPicture('contain'), { words: 'fit contain bars' });
  add('Clip', 'Mirror the picture', clip.mirrorPicture, { words: 'flip horizontal' });
  add('Clip', 'Flip the picture upside down', clip.flipPicture, { words: 'vertical rotate', deep: true });
  add('Clip', 'Reset position and size', clip.resetPicture, { words: 'layout transform', deep: true });
  for (const [corner, name] of [['top-left', 'top left'], ['top-right', 'top right'], ['bottom-left', 'bottom left'], ['bottom-right', 'bottom right']] as const) {
    add('Clip', `Picture in picture, ${name}`, () => clip.pictureInPicture(corner), { words: 'small corner facecam webcam', deep: true });
  }
  for (const m of clip.MOTIONS) add('Clip', `Motion: ${m.label}`, () => clip.motion(m), { words: 'animate zoom pan ken burns keyframes', deep: true });
  add('Clip', 'Remove motion', () => clip.motion(null), { words: 'animate zoom pan keyframes', deep: true });
  for (const [what, groups, words] of [
    ['Look and colour', ['look', 'color'], 'grade filter'],
    ['Sound settings', ['sound'], 'volume voice noise equalizer'],
    ['Size and position', ['size', 'punch'], 'layout scale crop zoom'],
    ['Effects', ['effects'], 'blur sharpen grain green screen'],
  ] as const) {
    add('Clip', `${what}: use on all clips`, () => clip.spreadSettings('all', [...groups], what), { words: `apply every ${words}` });
    add('Clip', `${what}: use on all clips from this file`, () => clip.spreadSettings('file', [...groups], what), { words: `apply same file ${words}`, deep: true });
  }
  add('Clip', 'Copy settings', () => copySettings(), { keys: `${ALT}${MOD}C`, words: 'look colour effects attributes' });
  add('Clip', 'Paste settings', () => openPasteSettings(), { keys: `${ALT}${MOD}V`, words: 'look colour effects attributes apply' });

  add('Project', 'Watermark', () => showProjectSection('Watermark'), { words: 'logo brand corner overlay channel' });
  add('Project', 'Make a vertical version', () => void makeVersion(1080, 1920), { words: 'shorts 9:16 reels copy tiktok' });

  add('Transition', 'Dissolve at this cut', () => applyTransition('dissolve', transitionDuration()), { keys: `${SHIFT}T`, words: 'crossfade' });
  for (const t of TRANSITION_TYPES) {
    add('Transition', `${TRANSITION_LABELS[t]} on every cut`, () => applyTransition(t, transitionDuration(), true), { words: 'transition all', deep: true });
  }

  add('View', 'Play or pause', cmd.togglePlay, { keys: 'Space' });
  add('View', 'Go to the start', cmd.goToStart, { keys: 'Home' });
  add('View', 'Go to the end', cmd.goToEnd, { keys: 'End' });
  add('View', 'Fullscreen preview', toggleFullscreen, { keys: 'F' });
  add('View', 'Zoom the timeline to fit', cmd.zoomToFit, { keys: `${SHIFT}Z` });
  add('View', 'Snapping on or off', cmd.toggleSnapping, { keys: 'N' });
  add('View', 'Magnetic main track on or off', cmd.toggleMagnetic, { keys: 'P' });
  add('View', 'Loop playback on or off', cmd.toggleLoop, { keys: `${SHIFT}L` });
  add('View', 'Safe-area guides on or off', () => useUi.getState().set({ safeAreas: !useUi.getState().safeAreas }), { words: 'grid thirds' });
  add('View', 'Save this frame as a PNG', () => void saveFrame(), { words: 'thumbnail screenshot snapshot export image' });
  add('View', 'Save this frame to the media library', () => void frameToLibrary(), { words: 'thumbnail still', deep: true });
  for (const [tab, label] of [['media', 'Media'], ['titles', 'Titles'], ['elements', 'Elements'], ['transitions', 'Transitions'], ['looks', 'Looks'], ['audio', 'Audio'], ['captions', 'Captions']] as const) {
    add('Go to', label, () => openTab(tab), { words: 'library tab panel' });
  }
  for (const f of FORMATS) add('Format', `${f.label} (${f.width}×${f.height})`, () => setCanvas(f.width, f.height), { words: 'canvas size aspect ratio shorts reels', deep: true });

  return list;
}

/** higher is better, 0 is no match: every typed word must be found */
export function score(c: Command, query: string): number {
  const label = c.label.toLowerCase();
  const all = `${label} ${c.group.toLowerCase()} ${(c.words ?? '').toLowerCase()}`;
  let total = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const at = label.indexOf(word);
    if (at === 0) total += 6;
    else if (at > 0 && label[at - 1] === ' ') total += 4;
    else if (at > 0) total += 3;
    else if (all.includes(word)) total += 1.5;
    else {
      // letters in order, for typos like "spt" → "split"
      let i = 0;
      for (const ch of label) if (ch === word[i]) i++;
      if (i < word.length || word.length < 3) return 0;
      total += 0.5;
    }
  }
  return total - (c.deep ? 0.2 : 0);
}
