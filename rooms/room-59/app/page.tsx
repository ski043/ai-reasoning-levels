'use client'
import { useEffect, useRef, useState } from 'react'
import type { suite } from './scene'
import BookingPanel from './panel'
import './style.css'

function Icon({ name }: { name: string }) {
  const paths: Record<string, string> = {
    audio: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
    mute: 'M3 9h4l5-4v14l-5-4H3z M16 10l5 5m0-5-5 5',
    light: 'M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9z M10 20h4m-3 3h2',
    mouse: 'M5 8a7 7 0 0114 0v8a7 7 0 01-14 0z M12 6v4',
    calendar: 'M4 5h16v16H4z M4 10h16M8 3v4m8-4v4',
    fan: 'M12 21 1 8Q12-3 23 8L12 21ZM4 12Q12 5 20 12M6 5l6 16V3m0 18L18 5M9 22l3-1 3 1',
  }
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export default function Page() {
  const host = useRef<HTMLDivElement>(null),
    world = useRef<ReturnType<typeof suite> | null>(null)
  const audio = useRef<AudioContext | null>(null),
    timer = useRef<number>(0)
  const [ready, setReady] = useState(false)
  const [sound, setSound] = useState(false),
    [light, setLight] = useState(true),
    [open, setOpen] = useState(false),
    [party, setParty] = useState(false)
  function tone(freq: number, delay: number, duration: number, volume: number) {
    const a = audio.current
    if (!a) return
    const osc = a.createOscillator(),
      g = a.createGain(),
      t = a.currentTime + delay
    osc.frequency.value = freq
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(volume, t + 0.04)
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration)
    osc.connect(g).connect(a.destination)
    osc.start(t)
    osc.stop(t + duration)
  }
  function surprise() {
    world.current?.party()
    setParty(true)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setParty(false), 10000)
    ;[261, 330, 392, 523, 659, 784, 1046, 784, 659, 523, 392, 523].forEach(
      (f, i) => tone(f, i * 0.68, 3, 0.12),
    )
  }
  useEffect(() => {
    let alive = true
    import('./scene').then(({ suite }) => {
      if (alive) {
        world.current = suite(
          host.current!,
          () => setLight((l) => !l),
          surprise,
        )
        setReady(true)
      }
    })
    return () => {
      alive = false
      world.current?.dispose()
      clearTimeout(timer.current)
      audio.current?.close()
    }
  }, [])
  useEffect(() => world.current?.light(light), [light])
  useEffect(() => world.current?.pause(open), [open])
  useEffect(() => {
    if (!sound) return
    let i = 0
    const play = () => {
      tone([293, 440, 587, 659, 493, 440, 329, 293][i++ % 8], 0, 5, 0.045)
      tone(146, 0, 5, 0.03)
    }
    play()
    const id = setInterval(play, 2400)
    return () => clearInterval(id)
  }, [sound])
  return (
    <main>
      <div ref={host} className="world" />
      {!ready && (
        <div className="loading">
          <Icon name="fan" />
          <small>ENTERING THE KOI SUITE</small>
        </div>
      )}
      <header hidden={!ready}>
        <div className="brand">
          <Icon name="fan" />
          <div>
            <small>ROOM 59</small>
            <h1>The Koi Suite</h1>
          </div>
        </div>
        <div className="row">
          <button
            className="round"
            title={sound ? 'Mute sound' : 'Enable sound'}
            onClick={() => {
              if (!audio.current) audio.current = new AudioContext()
              if (sound) audio.current.suspend()
              else audio.current.resume()
              setSound(!sound)
            }}
          >
            <Icon name={sound ? 'audio' : 'mute'} />
          </button>
          <button className="book" onClick={() => setOpen(true)}>
            <Icon name="calendar" />
            Book a stay
          </button>
        </div>
      </header>
      {party && (
        <div className="greeting">
          <small>THE KOI SUITE</small>Happy New Year
        </div>
      )}
      <footer hidden={!ready}>
        <div className="clock">
          <small>DECEMBER 31</small>11:59 <span>PM</span>
        </div>
        <div className="help">
          <b>W</b>
          <b>A</b>
          <b>S</b>
          <b>D</b> Move <i />
          <Icon name="mouse" /> Drag to look
        </div>
        <div className="row">
          <button
            className={'round ' + (light ? 'on' : '')}
            title={light ? 'Turn lights off' : 'Turn lights on'}
            onClick={() => setLight(!light)}
          >
            <Icon name="light" />
          </button>
          <button
            className="round"
            title="Press the red button"
            onClick={surprise}
          >
            <em />
          </button>
        </div>
      </footer>
      {open && <BookingPanel close={() => setOpen(false)} />}
    </main>
  )
}
