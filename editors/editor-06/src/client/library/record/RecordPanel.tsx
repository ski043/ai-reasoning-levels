import { Panel, Segmented, stored } from '../../ui';
import { CaptureView } from './CaptureView';
import { useCapture } from './capture';
import { useVoice } from './voice';
import { VoiceView } from './VoiceView';
import css from './RecordPanel.module.css';

type View = 'voice' | 'camera' | 'screen';
const view = stored<View>('library.record-view', 'voice');
export const showVoice = (): void => view.set('voice');
const isBusy = (phase: string) => ['countdown', 'recording', 'saving'].includes(phase);

export function RecordPanel() {
  const now = view.use(), busy = [useVoice((s) => s.phase), useCapture((s) => s.phase)].some(isBusy);
  return (
    <Panel title="Record">
      <div className={css.what}><Segmented wide label="What to record" value={now} disabled={busy} onChange={view.set} options={[{ value: 'voice', label: 'Voice' }, { value: 'camera', label: 'Camera' }, { value: 'screen', label: 'Screen' }]} /></div>
      {now === 'voice' ? <VoiceView /> : <CaptureView key={now} kind={now} />}
    </Panel>
  );
}
