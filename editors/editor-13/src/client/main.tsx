import { openBackup } from './Backups'
import { createRoot } from 'react-dom/client'
import { Component, useEffect, useState, type ReactNode } from 'react'
import { CloudUpload, LoaderCircle, RefreshCw } from 'lucide-react'
import '@fontsource-variable/inter/index.css'
import { Timeline } from './Timeline'
import { Preview } from './Preview'
import { Inspector } from './Inspector'
import { Library, Rail } from './Library'
import { Dialogues, Header } from './Dialogues'
import { boot, useEditor, state, set, refreshMedia, refreshJobs, problem } from './store'
import { handleKeys } from './keyboard'
import { ContextMenu, Tooltips, Flash } from './ui'
import { importFiles } from './actions'
import { importCaptions } from './captions'
import './style.css'
import './timeline.css'
import './panels.css'
import './modals.css'

class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
  state: { error?: Error } = {}
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    return this.state.error ? (
      <div className="startup">
        <img src="/cutroom.svg" alt="" />
        <h2>Cutroom needs to reload</h2>
        <p>{this.state.error.message}</p>
        <button className="secondary" onClick={() => location.reload()}>
          <RefreshCw size={14} />
          Reload editor
        </button>
      </div>
    ) : (
      this.props.children
    )
  }
}
function App() {
  const loaded = useEditor(s => s.loaded),
    error = useEditor(s => s.bootError)
  const timeline = useEditor(s => s.timelineHeight)
  const [drop, setDrop] = useState(false)
  useEffect(() => {
    void boot()
    window.addEventListener('keydown', handleKeys)
    let leave = 0
    const over = (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setDrop(true)
      clearTimeout(leave)
      leave = window.setTimeout(() => setDrop(false), 450)
    }
    const clear = (e: DragEvent) => {
      setDrop(false)
      // Project files and subtitles should also work when dropped directly
      // over a canvas or track with its own media drop target.
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length === 1 && /\.cutroom$/i.test(files[0].name)) {
        e.preventDefault()
        e.stopPropagation()
        openBackup(files[0])
      } else if (files.length && files.every(f => /\.(srt|vtt)$/i.test(f.name))) {
        e.preventDefault()
        e.stopPropagation()
        set({ panel: 'Captions' })
        for (const f of files) void importCaptions(f).catch(problem)
      }
    }
    const onDrop = (e: DragEvent) => {
      setDrop(false)
      if (e.defaultPrevented || !e.dataTransfer?.files.length) return
      e.preventDefault()
      const files = Array.from(e.dataTransfer.files)
      const media = files.filter(f => !f.name.match(/\.(srt|vtt)$/i))
      for (const f of files.filter(f => !media.includes(f))) void importCaptions(f).catch(problem)
      if (media.length) void importFiles(media)
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', onDrop)
    window.addEventListener('drop', clear, true)
    const poll = window.setInterval(() => {
      if (!state().loaded) return
      const pending = Object.values(state().assets).some(
        m =>
          m.preview === 'processing' ||
          m.proxy === 'processing' ||
          (m.hasAudio && m.waveform === undefined) ||
          (m.type === 'video' && m.thumbs === undefined),
      )
      if (pending) void refreshMedia().catch(() => {})
      if (
        state().jobs.some(j => j.status === 'running' || j.status === 'queued') ||
        state().dialog === 'exports'
      )
        void refreshJobs()
    }, 1200)
    const focus = () => {
      if (state().loaded) {
        void refreshMedia().catch(() => {})
        void refreshJobs()
      }
    }
    window.addEventListener('focus', focus)
    return () => {
      window.removeEventListener('keydown', handleKeys)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('drop', clear, true)
      window.removeEventListener('focus', focus)
      clearTimeout(leave)
      clearInterval(poll)
    }
  }, [])
  if (!loaded)
    return (
      <div className="startup">
        <img alt="Cutroom" src="/cutroom.svg" />
        {error ? (
          <>
            <h2>Couldn’t open the editor</h2>
            <p>{error}</p>
            <button
              className="secondary"
              onClick={() => {
                set({ bootError: '' })
                void boot()
              }}
            >
              <RefreshCw size={14} />
              Try again
            </button>
          </>
        ) : (
          <LoaderCircle className="spin" size={18} />
        )}
      </div>
    )
  return (
    <div
      className="app"
      onPointerDownCapture={e => {
        if (state().sampling && !(e.target as HTMLElement).closest('.picture,.key-sampler'))
          set({ sampling: undefined })
      }}
      style={
        timeline
          ? { gridTemplateRows: 'var(--top) minmax(0,1fr) min(' + timeline + 'px, calc(100vh - 310px))' }
          : undefined
      }
    >
      <Header />
      <div className="workspace">
        <Rail />
        <Library />
        <Preview />
        <Inspector />
      </div>
      <Timeline />
      {drop && (
        <div className="file-drop">
          <div>
            <CloudUpload size={34} />
            <h2>Drop to import</h2>
            <span>Video, audio, images or subtitles</span>
          </div>
        </div>
      )}
      <Dialogues />
      <ContextMenu />
      <Tooltips />
      <Flash />
    </div>
  )
}
createRoot(document.getElementById('root')!).render(
  <Boundary>
    <App />
  </Boundary>,
)
