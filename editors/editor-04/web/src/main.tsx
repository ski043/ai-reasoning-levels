import { createRoot } from 'react-dom/client'
import { start } from './state/session.ts'
import { get, live } from './state/store.ts'
import { App } from './ui/App.tsx'
import './style.css'

const root = createRoot(document.getElementById('root') as HTMLElement)
const begun = start()
root.render(<App />)
begun.catch((e) => console.error(e))

/** For the tests: the player, and the picture exactly as large as the project. */
declare global { interface Window { kerf: unknown } }
window.kerf = {
  get player() { return live.player },
  state: get,
  shot() {
    const { player } = live, c = document.querySelector('.pic canvas') as HTMLCanvasElement, w = c.width, h = c.height
    player.resize(player.project.width, player.project.height); player.paint()
    const url = c.toDataURL('image/png')
    player.resize(w, h); player.paint()
    return url
  },
}
