'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HudState, World } from '@/world/engine';
import BookingPanel from './booking/BookingPanel';
import Hud, { GuestCard } from './hud/Hud';

export default function Experience() {
  const stage = useRef<HTMLDivElement>(null);
  const markers = useRef<HTMLDivElement>(null);
  const worldRef = useRef<World | null>(null);
  const [world, setWorld] = useState<World | null>(null);
  const [progress, setProgress] = useState(0);
  const [entered, setEntered] = useState(false);
  const [hud, setHud] = useState<HudState | null>(null);
  const [booking, setBooking] = useState(false);
  const [card, setCard] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [lost, setLost] = useState(false);

  const openBooking = useCallback(() => {
    setCard(false);
    setBooking(true);
    worldRef.current?.openedLedger();
    worldRef.current?.exitTelescope();
    worldRef.current?.setOverlayOpen(true);
  }, []);
  const closeBooking = useCallback(() => {
    setBooking(false);
    worldRef.current?.setOverlayOpen(false);
  }, []);
  const closeCard = useCallback(() => {
    setCard(false);
    worldRef.current?.setOverlayOpen(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let instance: World | null = null;
    const params = new URLSearchParams(window.location.search);
    (async () => {
      const { World } = await import('@/world/engine');
      if (cancelled || !stage.current || !markers.current) return;
      instance = new World(stage.current, markers.current, {
        onProgress: (p) => !cancelled && setProgress(p),
        onHud: (h) => !cancelled && setHud(h),
        onOpenBooking: openBooking,
        onOpenNote: () => {
          setCard(true);
          instance?.setOverlayOpen(true);
        },
        onEscape: () => {
          setCard(false);
          setBooking(false);
          instance?.setOverlayOpen(false);
        },
        onContextLost: () => !cancelled && setLost(true),
      });
      worldRef.current = instance;
      await instance.init();
      if (cancelled) return;
      setWorld(instance);
      if (params.has('debug')) (window as unknown as { __suite: unknown }).__suite = instance.debug();
      if (params.has('autoenter')) {
        instance.enter(params.has('t') ? Number(params.get('t')) : undefined);
        setEntered(true);
      }
    })().catch((error: unknown) => {
      console.error(error);
      // the details are in the console; a guest only needs to know what happened
      const noGraphics = error instanceof Error && /webgl|context/i.test(error.message);
      if (!cancelled) setFailed(noGraphics ? 'This browser cannot show 3D graphics.' : 'A file of the suite could not be loaded.');
    });
    return () => {
      cancelled = true;
      worldRef.current = null;
      instance?.dispose();
    };
  }, [openBooking]);

  const enter = () => {
    world?.enter();
    setEntered(true);
  };

  return (
    <main className="experience">
      <div ref={stage} className="stage" />
      <div ref={markers} className="markers" aria-hidden />

      {world && entered && hud && <Hud hud={hud} world={world} bookingOpen={booking} onReserve={openBooking} />}
      {card && <GuestCard onClose={closeCard} />}
      <BookingPanel open={booking} onClose={closeBooking} onEvent={(e) => worldRef.current?.bookingEvent(e)} />

      {lost && !booking && (
        <div className="lost" role="alertdialog" aria-label="The view has gone dark">
          <div className="intro-card">
            <h1>The view has gone dark</h1>
            <p className="intro-lede">
              Your browser took the graphics away from the suite. Reload to light it again; your bookings are safe.
            </p>
            <button type="button" className="intro-enter" onClick={() => window.location.reload()}>Reload the suite</button>
            <p>
              <button type="button" className="intro-link" onClick={openBooking}>Open the reservation ledger</button>
            </p>
          </div>
        </div>
      )}

      {!entered && !booking && !lost && (
        <div className="intro">
          <div className="intro-card">
            <p className="intro-kicker">The top of the tower · Suite 365</p>
            <h1>The Year-Keeper’s Suite</h1>
            <p className="intro-lede">
              It is three minutes to midnight on New Year’s Eve. The fire is lit, the champagne is cold, and
              something very large is on its way.
            </p>
            {failed !== null ? (
              <>
                <p className="intro-error" role="alert">
                  {failed} You can still make a reservation below.
                </p>
                <button type="button" className="intro-enter" onClick={() => window.location.reload()}>Try again</button>
              </>
            ) : (
              <button type="button" className="intro-enter" disabled={!world} onClick={enter}>
                {world ? 'Enter the suite' : `Preparing your room… ${Math.round(progress * 100)}%`}
              </button>
            )}
            <div className="intro-progress" aria-hidden>
              <span style={{ transform: `scaleX(${progress})` }} />
            </div>
            <p className="intro-keys">
              Drag to look · <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to walk · click things to use them · sound on
            </p>
            <button type="button" className="intro-link" onClick={openBooking}>Only here to book a night?</button>
          </div>
        </div>
      )}
    </main>
  );
}
