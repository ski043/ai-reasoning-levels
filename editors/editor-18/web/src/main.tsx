import { render } from 'preact';
import { App } from './ui/App.tsx';
import { boot, emit, toast } from './store.ts';
import { loadFonts } from './engine/env.ts';
import { player } from './engine/player.ts';

render(<App />, document.getElementById('root')!);
void loadFonts().then(() => { player.invalidate(); emit(); });
boot().catch((e) => {
  toast(e.message, true);
  document.querySelector('.loading')!.textContent = `Could not open the editor: ${e.message}`;
});
if (!('VideoDecoder' in window)) toast('This browser cannot show video previews. Please use a current Chrome, Edge or Safari on http://localhost.', true);
(window as any).cutroom = { player };
