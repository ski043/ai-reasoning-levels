import { Volume, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useCommand } from '../edit/commands';
import { player } from '../engine/player';
import { usePlayer } from '../state/hooks';
import { IconButton, Popover, Slider } from '../ui';
import css from './Transport.module.css';

/** How loud the editor is. Never changes the video. */
export function VolumeControl() {
  const volume = usePlayer((s) => s.volume), muted = usePlayer((s) => s.muted), mute = useCommand('mute');
  const icon = muted || !volume ? VolumeX : volume < 0.34 ? Volume : volume < 0.67 ? Volume1 : Volume2;
  const toggle = () => { if (!volume && !muted) player.set({ volume: 0.8 }); else player.set({ muted: !muted }); };
  const slider = <Slider label="Volume of the preview" value={muted ? 0 : volume} min={0} max={1} step={0.01} defaultValue={1} format={(v) => `${Math.round(v * 100)} %`} onChange={(v) => player.set({ volume: v, muted: false })} />;
  const button = <IconButton icon={icon} label={muted ? 'Turn the sound on' : 'Mute the preview'} detail="Only here in the editor, not in the video" shortcut={mute.keys} pressed={muted} onClick={toggle} />;
  return (
    <>
      <span className={css.volume}>{button}<span className={css.slider}>{slider}</span></span>
      <span className={css.volumeSmall}>
        <Popover title="Volume of the preview" side="top" align="end" width={200} trigger={<IconButton icon={icon} label="Volume" pressed={muted} />}>
          <div className={css.volumePanel}>{button}{slider}</div>
        </Popover>
      </span>
    </>
  );
}
