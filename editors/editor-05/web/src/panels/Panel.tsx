import type { PanelId } from '../state/editor.ts';
import { AudioPanel } from './Audio.tsx';
import { CaptionsPanel } from './Captions.tsx';
import { EffectsPanel } from './Effects.tsx';
import { LooksPanel } from './Looks.tsx';
import { MediaPanel } from './Media.tsx';
import { ScriptPanel } from './Script.tsx';
import { ShapesPanel } from './Shapes.tsx';
import { TextPanel } from './Text.tsx';
import { TransitionsPanel } from './Transitions.tsx';

const PANELS: Record<PanelId, () => React.ReactNode> = { media: MediaPanel, audio: AudioPanel, script: ScriptPanel, text: TextPanel, captions: CaptionsPanel, shapes: ShapesPanel, transitions: TransitionsPanel, effects: EffectsPanel, looks: LooksPanel };

export function Panel({ id }: { id: PanelId }) {
  const Shown = PANELS[id];
  return <Shown key={id} />;
}
