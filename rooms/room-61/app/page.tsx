"use client"

import { useEffect, useRef, useState } from "react"
import type { Action, Controls } from "./scene/room"

import { Icon } from "./icons"
import { BookingDesk } from "./booking"

function Crest() {
  return (
    <svg width="51" height="62" viewBox="0 0 50 64" fill="none" stroke="currentColor" aria-hidden="true">
      <path d="M25 2 45 32 25 62 5 32Z M25 10 40 32 25 54 10 32Z" />
      <path d="m25 11 2.6 18L49 32l-21.4 3L25 53l-2.6-18L1 32l21.4-3Z" fill="currentColor" />
      <path d="m14 20 22 24M36 20 14 44" />
      <path d="m25 28 3 4-3 4-3-4z" fill="#38231c" />
    </svg>
  )
}

export default function Page() {
  const canvas = useRef<HTMLCanvasElement>(null),
    controller = useRef<Controls | null>(null)
  const ids = useRef<string[]>([])
  const tip = useRef<HTMLDivElement>(null)
  const [unavailable, setUnavailable] = useState(false)
  const [booking, setBooking] = useState(false)
  const [ready, setReady] = useState(false)
  const [state, setState] = useState({ lights: true, outdoors: false, sound: false, show: false })
  useEffect(() => {
    let active = true
    import("./scene/room")
      .then(({ explore }) => {
        if (!active) return
        const prompts: Record<Action, string> = {
          midnight: "Press the red button",
          book: "Reservations",
          sound: "Gramophone",
          lights: "Switch lights",
          balcony: "Balcony",
          suite: "Suite",
        }
        controller.current = explore(canvas.current!, {
          state: (key, value) => setState((prev) => ({ ...prev, [key]: value })),
          book: () => setBooking(true),
          hover: (name, x, y) => {
            const el = tip.current
            if (!el) return
            el.hidden = !name
            if (name) {
              el.textContent = prompts[name]
              el.style.left = Math.min(x + 16, window.innerWidth - 195) + "px"
              el.style.top = Math.max(10, y - 42) + "px"
            }
          },
        })
        setReady(true)
      })
      .catch((error) => {
        if (active) {
          console.error(error)
          setUnavailable(true)
        }
      })
    return () => {
      active = false
      controller.current?.destroy()
    }
  }, [])
  useEffect(() => {
    controller.current?.pause(booking)
  }, [booking])
  const perform = (name: Action) => controller.current?.action(name)
  return (
    <main className={ready ? "ready" : ""}>
      <canvas
        ref={canvas}
        aria-label="Starlight Suite. Drag to look around, use WASD or click the floor to walk."
      />
      <div className="shade" />
      {!ready && (
        <div className="loading">
          <Crest />
          Starlight Suite
          {unavailable && (
            <div className="offline" role="alert">
              The 3D room needs WebGL 2. Try a browser with hardware acceleration enabled.
              <button className="reserve" onClick={() => setBooking(true)}>
                Book a stay
              </button>
            </div>
          )}
        </div>
      )}
      <header>
        <div className="title">
          <Crest />
          <div>
            <h1>Starlight Suite</h1>
            <div className="eyebrow">
              Room 61 <span>✦</span> New Year’s Eve
            </div>
          </div>
        </div>
        <nav>
          <button
            className="circle glass"
            onClick={() => perform("sound")}
            aria-label={state.sound ? "Mute sound" : "Turn on sound"}
            title="Sound (M)"
            aria-pressed={state.sound}
          >
            <Icon name={state.sound ? "sound" : "muted"} />
          </button>
          <button
            className="circle glass"
            onClick={() => perform("lights")}
            aria-label={state.lights ? "Turn off lights" : "Turn on lights"}
            title="Lights (L)"
            aria-pressed={state.lights}
          >
            <Icon name="lights" />
          </button>
          <button className="reserve" onClick={() => setBooking(true)}>
            <Icon name="key" />
            Book a stay
          </button>
        </nav>
      </header>
      <footer>
        <div className="clock">
          <Icon name="moon" />
          {state.show ? "12:00" : "11:59"} <span>{state.show ? "AM" : "PM"}</span>
        </div>
        {state.show ? (
          <div className="wish">Happy New Year</div>
        ) : (
          <div className="help glass">
            <span className="keys">
              {"WASD".split("").map((x) => (
                <kbd key={x}>{x}</kbd>
              ))}
            </span>
            Move
            <i />
            <Icon name="mouse" />
            Drag to look
            <i />
            <Icon name="click" />
            Interact
          </div>
        )}
        <button className="view glass" onClick={() => perform(state.outdoors ? "suite" : "balcony")}>
          {state.outdoors ? "Back to suite" : "Balcony"}
          <Icon name="arrow" />
        </button>
      </footer>
      <div id="tip" ref={tip} hidden />
      {booking && <BookingDesk ids={ids} close={() => setBooking(false)} />}
    </main>
  )
}
