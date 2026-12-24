// The left side of the editor: the rail with the tools, and the panel of the one that is open.
import { AudioLines, Blend, BookmarkPlus, Captions, Clapperboard, Eraser, LayoutTemplate, Mic, Search, Shapes, Sparkles, TextQuote, Timer, Type, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type DragEvent } from 'react';
import { shell } from '../app/Shell';
import { NAMES } from '../app/words';
import { importTo } from '../edit/actions';
import { getCommand, registerCommands, subscribeCommands, type NewCommand } from '../edit/commands';
import { useSpeechAvailable } from '../speech/state';
import { showInTranscript, TranscriptPanel } from '../speech/TranscriptPanel';
import { useSpeechStatus } from '../speech/status';
import { watchWriting } from '../speech/writing';
import { getProject, setUi, useEditor } from '../state/store';
import { filesFromDrop, isSubtitleFile } from '../state/uploads';
import { Rail, type RailItem } from '../ui';
import { addTemplate, addTransition, defaultTransition } from './add';
import { AudioPanel } from './audio/AudioPanel';
import { CaptionsPanel } from './captions/CaptionsPanel';
import { openCaptionDialog } from './captions/state';
import { templates, type Template } from './catalogue/templates';
import { EffectsPanel, takeCubes } from './effects/EffectsPanel';
import { inPlaceOrder, MediaPanel } from './media/MediaPanel';
import { placeCommands } from './media/place';
import { FilePreview } from './media/preview/FilePreview';
import { revealMedia } from './media/state';
import { stopCapture, useCapture } from './record/capture';
import { RecordingBar } from './record/RecordingBar';
import { RecordPanel, showVoice } from './record/RecordPanel';
import { Unfinished } from './record/Unfinished';
import { recordKey } from './record/voice';
import { ShapesPanel } from './shapes/ShapesPanel';
import { saveSelection } from './templates/actions';
import { TemplatesPanel } from './templates/TemplatesPanel';
import { TitlesPanel } from './titles/TitlesPanel';
import { TransitionsPanel } from './transitions/TransitionsPanel';
import css from './Library.module.css';

type PanelId = 'media' | 'record' | 'titles' | 'captions' | 'transcript' | 'audio' | 'shapes' | 'transitions' | 'effects' | 'templates';
interface Tool { id: PanelId; /** On the rail. */ label: string; /** In the list of commands. */ title: string; icon: LucideIcon; panel: ComponentType; /** Only where speech recognition is installed. */ hears?: boolean }

const TOOLS: Tool[] = [
  { id: 'media', label: 'Media', title: 'Open media', icon: Clapperboard, panel: MediaPanel },
  { id: 'record', label: 'Record', title: 'Open recording', icon: Mic, panel: RecordPanel },
  { id: 'titles', label: 'Titles', title: 'Open titles', icon: Type, panel: TitlesPanel },
  { id: 'captions', label: 'Captions', title: 'Open captions', icon: Captions, panel: CaptionsPanel },
  { id: 'transcript', label: 'Transcript', title: 'Open transcript', icon: TextQuote, panel: TranscriptPanel, hears: true },
  { id: 'audio', label: 'Audio', title: 'Open audio', icon: AudioLines, panel: AudioPanel },
  { id: 'shapes', label: 'Shapes', title: 'Open shapes and stickers', icon: Shapes, panel: ShapesPanel },
  { id: 'transitions', label: 'Transitions', title: 'Open transitions', icon: Blend, panel: TransitionsPanel },
  { id: 'effects', label: 'Effects', title: 'Open effects and looks', icon: Sparkles, panel: EffectsPanel },
  { id: 'templates', label: 'Templates', title: 'Open templates', icon: LayoutTemplate, panel: TemplatesPanel },
];
const RAIL: RailItem<PanelId>[] = TOOLS.map((t) => ({ value: t.id, label: t.label, icon: t.icon }));

/** An older version may have remembered a panel that does not exist any more. */
const useOpenPanel = () => { const id = useEditor((s) => s.ui.panel), hears = useSpeechAvailable(); return TOOLS.find((t) => t.id === id && (hears || !t.hears)) ?? TOOLS[0]; };

/** What there is to choose from here, with what goes on in it. */
function useRail(): RailItem<PanelId>[] {
  const hears = useSpeechAvailable(), status = useSpeechStatus();
  // People can change the keys.
  const keys = useSyncExternalStore(subscribeCommands, () => TOOLS.map((t) => getCommand(`panel-${t.id}`)?.keys[0] ?? '').join('\n'));
  return useMemo(() => {
    const key = keys.split('\n');
    return RAIL.map((it, i) => ({ ...it, shortcut: key[i] || undefined, ...(status && it.value === status.tool ? { progress: status } : {}) })).filter((_, i) => hears || !TOOLS[i].hears);
  }, [hears, status, keys]);
}

export function openPanel(id: PanelId): void {
  setUi({ panel: id });
  shell.setLibraryOpen(true);
}

/** To the search field of the open panel. */
function findInLibrary(): void {
  shell.setLibraryOpen(true);
  requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-library] input[type="search"]')?.focus());
}

/** Ends whatever is being recorded, or else begins a voice-over. */
function pressRecord(): void {
  openPanel('record');
  const { phase } = useCapture.getState();
  if (phase === 'recording') void stopCapture();
  else if (phase === 'off' || phase === 'ready') { showVoice(); void recordKey(); }
}

/** The number keys follow the rail from top to bottom: 1 to 9, then 0. */
const toolCommands = (hears: boolean): NewCommand[] => TOOLS.filter((t) => hears || !t.hears)
  .map((t, i) => ({ id: `panel-${t.id}`, title: t.title, group: 'Add', keys: [String((i + 1) % 10)], icon: t.icon, run: () => openPanel(t.id) }));

/** Only there when speech can be recognised. */
const SPEECH_COMMANDS: NewCommand[] = [
  { id: 'write-captions', title: 'Write captions from speech', group: 'Add', keys: ['Shift+W'], icon: AudioLines, run: () => { openPanel('captions'); openCaptionDialog('speech'); } },
  { id: 'shorten-pauses', title: `${NAMES.pauses} in speech`, words: 'shorten silences transcript', group: 'Cutting', icon: Timer, run: () => { openPanel('transcript'); showInTranscript('pauses'); } },
  { id: 'remove-fillers', title: 'Remove filler words', group: 'Cutting', icon: Eraser, run: () => { openPanel('transcript'); showInTranscript('fillers'); } },
];
const COMMANDS: NewCommand[] = [
  { id: 'find-in-library', title: 'Search in the library', group: 'Add', keys: ['Mod+F'], icon: Search, run: findInLibrary },
  ...placeCommands(inPlaceOrder),
  { id: 'save-template', title: 'Save as a template', words: 'preset intro outro lower third reuse again own my templates', group: 'Editing', icon: BookmarkPlus, enabled: () => !!getProject() && useEditor.getState().selection.ids.length > 0, run: () => { openPanel('templates'); saveSelection(); } },
  { id: 'record', run: pressRecord },
  { id: 'captions', run: () => openPanel('captions') },
  { id: 'add-transition', run: () => { addTransition(defaultTransition.get()); } },
];

/** Every template can be added from the list of commands, and people can give it a key. */
const templateCommands = (list: readonly Template[]): NewCommand[] => list.map((t) => ({ id: `template-${t.id}`, title: `Add template ${t.name}`, words: 'my templates preset intro outro', group: 'Add', icon: LayoutTemplate, run: () => { addTemplate(t.id); } }));

/** Always on screen while a project is open, so it also looks after what works without an open panel. */
export function LibraryRail() {
  const tool = useOpenPanel(), open = shell.useLibraryOpen(), rail = useRail(), hears = useSpeechAvailable(), own = templates.use();
  useEffect(() => registerCommands(toolCommands(hears)), [hears]);
  useEffect(() => registerCommands(COMMANDS), []);
  useEffect(() => (hears ? registerCommands(SPEECH_COMMANDS) : undefined), [hears]);
  useEffect(() => registerCommands(templateCommands(own)), [own]);
  useEffect(() => watchWriting(), []);
  useEffect(() => {
    const reveal = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      openPanel('media');
      revealMedia(id);
    };
    window.addEventListener('rushes:reveal-media', reveal);
    return () => window.removeEventListener('rushes:reveal-media', reveal);
  }, []);
  return (
    <>
      <Rail label="Tools" items={rail} value={open ? tool.id : null} onSelect={(id) => { if (open && id === tool.id) shell.setLibraryOpen(false); else openPanel(id); }} />
      {!(open && tool.id === 'record') && <RecordingBar onOpen={() => openPanel('record')} />}
      {!open && <Unfinished floating />}
      <FilePreview />
    </>
  );
}

export function LibraryPanel() {
  const { panel: Open } = useOpenPanel(), [over, setOver] = useState(false), depth = useRef(0);
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files');
  const leave = () => { depth.current = 0; setOver(false); };
  return (
    <div
      className={css.library} data-library=""
      onDragEnter={(e) => { if (hasFiles(e)) { e.preventDefault(); depth.current++; setOver(true); } }}
      onDragOver={(e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } }}
      onDragLeave={(e) => { if (hasFiles(e) && --depth.current <= 0) leave(); }}
      onDrop={(e) => { if (!hasFiles(e)) return; e.preventDefault(); leave(); void filesFromDrop(e.dataTransfer).then(takeFiles); }}
    >
      <Unfinished />
      <div className={css.panel}><Open /></div>
      {over && <div className={css.drop}><p>Drop to import</p></div>}
    </div>
  );
}

/** Dropped files go to the panel they belong to: colour tables to the looks, subtitles to the captions, the rest to the media. */
async function takeFiles(files: File[]): Promise<void> {
  const cubes = files.filter((f) => /\.cube$/i.test(f.name)), rest = files.filter((f) => !cubes.includes(f));
  if (cubes.length) { if (!rest.length) openPanel('effects'); await takeCubes(cubes); }
  if (!rest.length) return;
  openPanel(rest.every(isSubtitleFile) ? 'captions' : 'media');
  await importTo(rest);
}
