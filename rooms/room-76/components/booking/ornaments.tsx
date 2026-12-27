'use client';
// Little Art Deco flourishes, all drawn here: no images, no fonts.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { useDesk } from './desk';

export function Rule({ children }: { children?: ReactNode }) {
  return (
    <div className="nl-rule" aria-hidden={children ? undefined : true}>
      <i />
      {children ?? <b />}
      <i />
    </div>
  );
}

export type StampTone = 'ink' | 'green' | 'wine' | 'amber';

export const stampTone = (word: string): StampTone =>
  word === 'CONFIRMED' ? 'green' : word === 'CANCELLED' || word === 'LAPSED' ? 'wine' : word === 'HELD' ? 'amber' : 'ink';

/** A rubber stamp, slightly unevenly inked. */
export function Stamp({ word, date, className = '' }: { word: string; date: string; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <svg className={`nl-stamp nl-stamp--${stampTone(word)} ${className}`} viewBox="0 0 180 180" role="img" aria-label={word.toLowerCase()}>
      <defs>
        <path id={`${id}t`} d="M 31 90 A 59 59 0 0 1 149 90" />
        <path id={`${id}b`} d="M 23 90 A 67 67 0 0 0 157 90" />
        <filter id={`${id}f`} x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="grain" />
          <feDisplacementMap in="SourceGraphic" in2="grain" scale="2.4" result="rough" />
          <feColorMatrix in="grain" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.2 2.75" result="wear" />
          <feComposite in="rough" in2="wear" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id}f)`} fill="currentColor" stroke="none">
        <g fill="none" stroke="currentColor">
          <circle cx="90" cy="90" r="80" strokeWidth="3.5" />
          <circle cx="90" cy="90" r="74" strokeWidth="1" />
          <circle cx="90" cy="90" r="50" strokeWidth="1.2" />
        </g>
        <text className="nl-stamp-ring">
          <textPath href={`#${id}t`} startOffset="50%" textAnchor="middle">THE NIGHT PORTER</textPath>
        </text>
        <text className="nl-stamp-ring">
          <textPath href={`#${id}b`} startOffset="50%" textAnchor="middle">✦ SUITE 365 ✦</textPath>
        </text>
        <text className="nl-stamp-date" x="90" y="124" textAnchor="middle">{date}</text>
        <path d="M90 50 l4 9 9 4 -9 4 -4 9 -4 -9 -9 -4 9 -4z" />
        <g transform="rotate(-4 90 90)">
          <path className="nl-stamp-band" d="M4 74 H176 V108 H4 Z" strokeWidth="2.5" stroke="currentColor" />
          <text className="nl-stamp-word" x="90" y="98" textAnchor="middle">{word}</text>
        </g>
      </g>
    </svg>
  );
}

/** The booking reference, selectable and copyable. */
export function Reference({ id }: { id: string }) {
  const { copy } = useDesk();
  const [state, setState] = useState<'idle' | 'done' | 'select'>('idle');
  const code = useRef<HTMLElement>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onCopy = async () => {
    const ok = await copy(id);
    if (!ok && code.current) window.getSelection()?.selectAllChildren(code.current);
    setState(ok ? 'done' : 'select');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState('idle'), ok ? 1600 : 4000);
  };

  return (
    <div className="nl-ref">
      <span className="nl-label">Reference</span>
      <code ref={code} title={id}>{id}</code>
      <button type="button" className="nl-copy" onClick={onCopy} aria-label={`Copy reference ${id}`}>
        {state === 'done' ? 'Copied ✓' : state === 'select' ? 'Press ⌘/Ctrl C' : 'Copy'}
      </button>
    </div>
  );
}
