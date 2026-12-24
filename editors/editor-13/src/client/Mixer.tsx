import { SlidersVertical, Volume2, VolumeX, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { type Track, clamp, isTitle, itemsOn, tracksOf } from '../shared/model'
import { changeTrack } from './actions'
import { getPlayer } from './Preview'
import { edit, set, useEditor, useTransport } from './store'
import { IconButton, Slider } from './ui'

function Meter({ track, compact = false }: { track?: string; compact?: boolean }) {
  const bars = useRef<HTMLDivElement>(null)
  const playing = useTransport(s => s.playing)
  useEffect(() => {
    const el = bars.current!
    const segments = Array.from(el.querySelectorAll('i'))
    const label = el.querySelector('small')
    let frame = 0,
      previous = 0,
      held = -99,
      lastPeak = 0
    const values = [-60, -60]
    function draw(now: number) {
      const p = getPlayer()
      const bus = track ? p?.buses.get(track) : p?.mix
      const elapsed = previous ? Math.min((now - previous) / 1000, 1) : 1
      previous = now
      for (const side of [0, 1] as const) {
        const value = playing && bus ? bus.peak(side) : 0
        const db = value ? 20 * Math.log10(value) : -99
        values[side] = Math.max(db, values[side] - elapsed * 35, -60)
        segments[side].style.clipPath = 'inset(0 ' + clamp(-values[side] / 60) * 100 + '% 0 0)'
        if (db >= held || now - lastPeak > 1200) {
          held = db
          lastPeak = now
        }
      }
      if (label) {
        label.textContent = held <= -60 ? '−∞' : held.toFixed(1)
        label.classList.toggle('peak', held >= 0)
      }
      if (playing) frame = requestAnimationFrame(draw)
    }
    draw(performance.now())
    return () => cancelAnimationFrame(frame)
  }, [playing, track])
  return (
    <div className={'stereo' + (compact ? ' compact' : '')} ref={bars} aria-hidden="true">
      <div>
        <b>
          <i />
        </b>
        <b>
          <i />
        </b>
      </div>
      {!compact && <small>−∞</small>}
    </div>
  )
}
export function MixerButton() {
  const mixer = useEditor(s => s.mixer)
  const solo = useEditor(s => s.p.tracks?.some(t => t.solo && !t.hidden && !t.muted))
  return (
    <button
      className={'mixer-btn' + (mixer ? ' on' : '')}
      data-tip="Audio mixer|A"
      aria-label="Audio mixer"
      aria-pressed={!!mixer}
      onClick={() => set({ mixer: !mixer })}
    >
      <SlidersVertical size={15} />
      <Meter compact />
      {solo && <strong>S</strong>}
    </button>
  )
}
function Channel({ t }: { t: Track }) {
  return (
    <section className="channel">
      <div className="channel-name">
        <strong data-tip={t.name}>{t.name}</strong>
        <button
          aria-pressed={!!t.solo}
          className={'solo' + (t.solo ? ' on' : '')}
          data-tip="Solo this track"
          aria-label={'Solo ' + t.name}
          onClick={() =>
            changeTrack(t.id, t.solo ? { solo: false } : { solo: true, muted: false, hidden: false })
          }
        >
          S
        </button>
        <IconButton
          tip={(t.muted ? 'Unmute ' : 'Mute ') + t.name + ' in mixer'}
          size={15}
          icon={t.muted ? VolumeX : Volume2}
          active={t.muted}
          onClick={() => changeTrack(t.id, t.muted ? { muted: false } : { muted: true, solo: false })}
        />
      </div>
      <Meter track={t.id} />
      <Slider
        label={t.name + ' gain'}
        value={t.volume ?? 1}
        max={2}
        reset={1}
        onChange={volume => changeTrack(t.id, { volume })}
      />
    </section>
  )
}
export function Mixer() {
  const p = useEditor(s => s.p),
    assets = useEditor(s => s.assets)
  const tracks = tracksOf(p).filter(
    t =>
      t.group === 'audio' || t.solo || itemsOn(p, t).some(i => !isTitle(i) && assets[i.mediaId]?.hasAudio),
  )
  return (
    <aside className="inspector mixer" aria-label="Audio mixer">
      <div className="inspector-label">
        Audio mixer
        <IconButton tip="Close mixer" size={16} icon={X} onClick={() => set({ mixer: false })} />
      </div>
      <div className="inspector-scroll">
        <section className="channel main-mix">
          <div className="channel-name">
            <strong>Master</strong>
            <span>Peak · dBFS</span>
          </div>
          <Meter />
          <div className="meter-labels">
            {['−60', '−48', '−36', '−24', '−12', '0'].map(v => (
              <span key={v}>{v}</span>
            ))}
          </div>
          <Slider
            label="Master volume"
            value={p.masterVolume ?? 1}
            max={2}
            reset={1}
            onChange={v =>
              edit(
                'Master volume',
                p => {
                  p.masterVolume = v
                },
                'master',
              )
            }
          />
        </section>
        {tracks.map(t => (
          <Channel key={t.id} t={t} />
        ))}
        <p className="hint">
          Meters show the mix before monitor volume. Solo and mute apply to the export.
        </p>
        {tracks.some(t => t.solo) && (
          <button
            className="secondary clear-solo"
            onClick={() =>
              edit('Clear solos', p => {
                for (const t of p.tracks ?? []) t.solo = false
              })
            }
          >
            Clear solos
          </button>
        )}
      </div>
    </aside>
  )
}
