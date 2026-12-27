'use client';
// What every part of the panel may ask of it.
import { createContext, useContext, useEffect, useRef } from 'react';
import type { Booking } from './api';
import type { Ledger } from './useLedger';

export interface StampMark {
  word: string;
  n: number;
}

export interface Desk {
  ledger: Ledger;
  today: string;
  /** Fresh ink on cards that were just acted on, by booking id. */
  stamps: Record<string, StampMark>;
  /** A card to bring into view. */
  highlight: string | null;
  /** Resolve to an error message, or null when it worked (or was already on its way). */
  confirm(booking: Booking): Promise<string | null>;
  cancel(booking: Booking): Promise<string | null>;
  openMove(booking: Booking): void;
  rebook(booking: Booking): void;
  copy(text: string): Promise<boolean>;
  /** Registers something Escape should dismiss before it closes the panel. */
  pushEscape(dismiss: () => void): () => void;
}

export const DeskContext = createContext<Desk | null>(null);

export function useDesk(): Desk {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error('The ledger is not open.');
  return desk;
}

/** While `active`, Escape calls `dismiss` instead of closing the panel. */
export function useEscape(active: boolean, dismiss: () => void) {
  const { pushEscape } = useDesk();
  const latest = useRef(dismiss);
  useEffect(() => {
    latest.current = dismiss;
  });
  useEffect(() => {
    if (active) return pushEscape(() => latest.current());
  }, [active, pushEscape]);
}
