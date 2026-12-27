'use client';
import { useEffect, useRef } from 'react';
import type { HudState, World } from '@/world/engine';
import type { InteractionId } from '@/world/types';

const DISCOVERIES: [InteractionId, string][] = [
  ['note', 'Read the card on the desk'],
  ['switch', 'Flip the light switch'],
  ['doors', 'Step onto the balcony'],
  ['telescope', 'Look through the telescope'],
  ['champagne', 'Pop the champagne'],
  ['gramophone', 'Try the gramophone'],
  ['fireplace', 'Stoke the fire'],
  ['clock', 'Wind the grandfather clock'],
  ['ledger', 'Open the reservation ledger'],
  ['button', 'Press the red button'],
];

const pad = (n: number) => String(n).padStart(2, '0');

function clockParts(storySeconds: number, year: number) {
  const day = ((Math.floor(storySeconds) % 86400) + 86400) % 86400;
  const time = `${pad(Math.floor(day / 3600))}:${pad(Math.floor((day % 3600) / 60))}:${pad(day % 60)}`;
  if (storySeconds >= 0) return { time, sub: `1 January ${year}` };
  const left = Math.ceil(-storySeconds);
  const min = Math.floor(left / 60);
  return { time, sub: `31 December · ${min ? `${min} min ` : ''}${left % 60} s to midnight` };
}

export default function Hud({ hud, world, bookingOpen, onReserve }: {
  hud: HudState;
  world: World;
  bookingOpen: boolean;
  onReserve: () => void;
}) {
  const clock = clockParts(hud.storySeconds, hud.year);
  const found = new Set(hud.found);
  const done = DISCOVERIES.filter(([id]) => found.has(id)).length;

  return (
    <div className={`hud${bookingOpen ? ' hud--docked' : ''}`}>
      <header className="hud-brand">
        <span className="hud-brand-no">Suite 365</span>
        <span className="hud-brand-name">The Year-Keeper’s Suite</span>
      </header>

      <div className="hud-clock" role="timer" aria-label={`Story clock ${clock.time}`}>
        <span className="hud-clock-time">{clock.time}</span>
        <span className="hud-clock-sub">{clock.sub}</span>
      </div>

      {hud.notice && (
        <p className="hud-notice" key={`notice-${hud.notice.id}`} role="status">{hud.notice.text}</p>
      )}

      {hud.callout ? (
        <div className="hud-callout" role="status">
          <p>
            {hud.callout === 'countdown'
              ? 'Almost midnight. The balcony doors are open, and the best seat is out there.'
              : 'Happy New Year! The sky is writing it for you. Step out onto the balcony.'}
          </p>
          <button type="button" className="hud-btn hud-btn--primary" onClick={() => world.stepOut()}>
            Walk me out
          </button>
        </div>
      ) : hud.help && (
        <p className="hud-help">Drag to look · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to walk · click things to use them</p>
      )}

      {hud.countdown !== null && (
        <div className="hud-countdown" key={`count-${hud.countdown}`} aria-live="polite">{hud.countdown}</div>
      )}

      {hud.banner && (
        <div className="hud-banner">
          <span className="hud-banner-top">Happy New Year</span>
          <span className="hud-banner-year">{hud.year}</span>
        </div>
      )}

      {hud.prompt && (
        <div className="hud-prompt" style={{ left: hud.prompt.x, top: hud.prompt.y }}>{hud.prompt.text}</div>
      )}

      {!hud.telescope && <span className="hud-dot" aria-hidden />}

      {hud.telescope && (
        <div className="hud-telescope">
          <span>Drag to sweep the city · click to step back</span>
        </div>
      )}

      <aside className="hud-finds">
        <button type="button" className="hud-finds-title" aria-label={`Things to do, ${done} of ${DISCOVERIES.length} found`}>
          ✦ Things to do <b>{done}/{DISCOVERIES.length}</b>
        </button>
        <ul>
          {DISCOVERIES.map(([id, label]) => (
            <li key={id} className={found.has(id) ? 'done' : ''}>{label}</li>
          ))}
        </ul>
        <p>Drag to look · WASD or arrows to walk · click floor to stroll · click or E to use</p>
      </aside>

      <nav className="hud-bar" aria-label="Room controls">
        <button type="button" className="hud-btn hud-btn--primary" onClick={onReserve}>Reserve <kbd>B</kbd></button>
        <button type="button" className="hud-btn" aria-pressed={hud.lampsOn} onClick={() => world.toggleLights()}>
          Lights {hud.lampsOn ? 'on' : 'off'} <kbd>L</kbd>
        </button>
        <button type="button" className="hud-btn" aria-pressed={!hud.muted} onClick={() => world.toggleMute()}>
          Sound {hud.muted ? 'off' : 'on'} <kbd>M</kbd>
        </button>
        <button type="button" className="hud-btn" aria-pressed={hud.hints} onClick={() => world.toggleHints()}>
          Hints {hud.hints ? 'on' : 'off'} <kbd>H</kbd>
        </button>
      </nav>
    </div>
  );
}

export function GuestCard({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => close.current?.focus(), []);
  return (
    <div className="card-veil" onClick={onClose}>
      <article className="card" role="dialog" aria-modal="true" aria-label="A card for you" onClick={(e) => e.stopPropagation()}>
        <h2>Welcome to Suite 365</h2>
        <p>At midnight the old year has to be carried out of the building. Someone comes for it. He is very large, very gentle, and swims better than you would expect in thin air.</p>
        <p>If you cannot wait for him, there is a red button. He does not mind being called twice.</p>
        <p>The champagne is ours to give. The grandfather clock may be wound either way. The balcony is swept. And should you wish to wake up here another night, the ledger is on the desk.</p>
        <p className="card-sign">— The Year-Keeper</p>
        <button ref={close} type="button" className="hud-btn hud-btn--primary" onClick={onClose}>Put the card down</button>
      </article>
    </div>
  );
}
