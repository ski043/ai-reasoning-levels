import { player, useEditor } from '../../state/store.ts';
import { downloadBlob, safeFileName } from '../srt.ts';
import { importFiles } from '../upload.ts';

async function still(): Promise<Blob | null> {
  const { project, toast } = useEditor.getState();
  if (!project) return null;
  player.pause();
  try {
    const blob = await player.snapshot(undefined, project.height);
    if (!blob) toast('There is no picture to save yet.');
    return blob;
  } catch {
    toast('The frame could not be captured.', 'error');
    return null;
  }
}

const fileName = () => {
  const { project, playhead } = useEditor.getState();
  return `${safeFileName(project?.name ?? 'video')} ${playhead.toFixed(2).replace('.', '-')}s.png`;
};

export async function saveFrame(): Promise<void> {
  const name = fileName();
  const blob = await still();
  if (!blob) return;
  downloadBlob(name, blob);
  useEditor.getState().toast(`Saved ${name}`, 'success');
}

export async function frameToLibrary(): Promise<void> {
  const name = fileName();
  const blob = await still();
  if (!blob) return;
  const [item] = await importFiles([new File([blob], name, { type: 'image/png' })]);
  if (item) useEditor.getState().toast('The frame is in your media library.', 'success');
}
