"use client";

import "@fontsource/federo/latin.css";
import "@fontsource/la-belle-aurore/latin.css";
import "@fontsource/sorts-mill-goudy/latin.css";
import "@fontsource/sorts-mill-goudy/latin-italic.css";

import { useEffect, useId, useRef } from "react";
import { isClosed } from "@/lib/client/bookings";
import DeskBoundary from "./DeskBoundary";
import HotelFront from "./HotelFront";
import { focusFirstNight, goTo, STAYS_ID, useFocusKeeper, useModal } from "./hooks";
import RegistrationCard from "./RegistrationCard";
import StayList from "./StayList";
import { HoldTime, StampInk } from "./StayParts";
import { useFrontDesk, type DeskEvent, type FrontDesk } from "./useFrontDesk";
import paper from "./Paper.module.css";
import styles from "./Reservations.module.css";

export interface ReservationsProps {
  open: boolean;
  /** How long a hold lasts. */
  holdSeconds: number;
  onClose(): void;
  /** For sounds and lamps in the 3D room. Also called while the dialog is closed, if a stay changes by itself. */
  onEvent?(event: DeskEvent): void;
}

/** The booking desk. Closed, it renders nothing but keeps everything the guest has filled in. */
export default function Reservations(props: ReservationsProps) {
  return (
    <DeskBoundary open={props.open} onClose={props.onClose}>
      <Desk {...props} />
    </DeskBoundary>
  );
}

function Desk({ open, holdSeconds, onClose, onEvent }: ReservationsProps) {
  const desk = useFrontDesk(open, onEvent);
  return open ? <DeskDialog desk={desk} holdSeconds={holdSeconds} onClose={onClose} /> : null;
}

function DeskDialog({ desk, holdSeconds, onClose }: { desk: FrontDesk; holdSeconds: number; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const calendarId = useId();
  useModal(dialog);
  useFocusKeeper(dialog);
  const openStays = desk.mine.filter((booking) => !isClosed(booking)).length;
  const hold = desk.store.getNextHold();

  const movingId = desk.moving?.id;
  const needsNights = desk.card.kind === "move" && !desk.card.isFilledIn;
  useEffect(() => {
    if (!movingId || !needsNights) return;
    focusFirstNight(dialog.current!);
  }, [movingId, needsNights]);

  // The second half of a double click may find a new button under the pointer. It does not count there.
  const firstClicked = useRef<Element | null>(null);
  function handleClickCapture(event: React.MouseEvent) {
    const button = (event.target as Element).closest("button");
    if (event.detail <= 1) firstClicked.current = button;
    else if (button !== firstClicked.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  function handleKey(event: React.KeyboardEvent) {
    event.stopPropagation(); // Letters typed here must not walk the guest around the room.
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "Tab") keepFocusInside(event, dialog.current!);
  }

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onClickCapture={handleClickCapture}
      onKeyDown={handleKey}
      onKeyUp={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <StampInk />
      <div className={styles.panel}>
        <header className={styles.header}>
          <h2 id={titleId}>Reservations</h2>
          <p>A light in the window means the night is free.</p>
          <button type="button" className={styles.jump} onClick={() => goTo(STAYS_ID)}>
            Your stays{openStays > 0 && ` (${openStays})`}
          </button>
          {hold?.holdExpiresAt && (
            <HoldTime until={hold.holdExpiresAt} className={styles.hold}>
              <span> on your hold</span>
            </HoldTime>
          )}
          <button type="button" className={styles.close} onClick={onClose}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M3 3L13 13M13 3L3 13" />
            </svg>
            <span>Close</span>
          </button>
        </header>
        <div className={styles.scroller} data-scroller>
          <div className={styles.desk}>
            <HotelFront desk={desk} id={calendarId} />
            <RegistrationCard desk={desk} holdSeconds={holdSeconds} />
            <StayList desk={desk} />
          </div>
        </div>
      </div>
      <p role="status" className={paper.hidden}>
        {desk.announcement}
      </p>
    </dialog>
  );
}

/** A native modal still lets Tab wander off into the browser, or into the page around an iframe. */
function keepFocusInside(event: React.KeyboardEvent, container: HTMLElement) {
  const stops = [...container.querySelectorAll<HTMLElement>("button, input, a[href]")].filter(
    (element) => element.tabIndex >= 0 && !element.matches(":disabled") && element.offsetParent !== null,
  );
  const [first, last] = [stops[0], stops.at(-1)];
  const from = document.activeElement;
  if (event.shiftKey ? from === first || from === container : from === last) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}
