import type { ReactNode } from "react";
import { useBookingStore } from "@/components/reservations/hooks";
import { HoldTime } from "@/components/reservations/StayParts";
import type { RoomView } from "@/lib/room/experience";
import styles from "./Room.module.css";

interface HudProps {
  view: RoomView;
  /** A stay has changed since the guest was last at the desk. */
  unread: boolean;
  onDesk(): void;
  onPlan(): void;
  onHelp(): void;
  onMute(): void;
}

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

/** The few buttons that are always there. Everything else is in the room. */
export default function Hud({ view, unread, onDesk, onPlan, onHelp, onMute }: HudProps) {
  const hold = useBookingStore().getNextHold();
  // Screen readers get a name that stays the same. The time in it would be read out every second.
  const name = `Reservations${hold ? ", a hold is running" : ""}${unread ? ", there is news about your stays" : ""}`;
  return (
    <nav className={styles.hud} aria-label="Room service">
      <button type="button" className={styles.primary} onClick={onDesk} aria-label={name} title={hold && "Your hold runs out when the time is up. Confirm it here."}>
        Reservations
        {hold?.holdExpiresAt && <HoldTime until={hold.holdExpiresAt} className={styles.hold} />}
        {unread && <i className={styles.unread} />}
      </button>
      <button type="button" onClick={onPlan}>
        Room plan
      </button>
      <button type="button" className={styles.round} onClick={onMute} aria-pressed={view.muted} aria-label={view.muted ? "Turn the sound on" : "Turn the sound off"} title={view.muted ? "Sound on (M)" : "Sound off (M)"}>
        <Icon>
          <path d="M4 9.5h3.5L12 5.8v12.4l-4.5-3.7H4z" />
          {view.muted ? <path d="M15.5 9.5l5 5m0-5l-5 5" /> : <path d="M15.4 9a4.2 4.2 0 0 1 0 6M17.8 6.6a7.6 7.6 0 0 1 0 10.8" />}
        </Icon>
      </button>
      <button type="button" className={styles.round} onClick={onHelp} aria-label="Help" title="Help (H)">
        <Icon>
          <path d="M9 9.2a3.1 3.1 0 1 1 4.6 2.7c-1.1.6-1.6 1.2-1.6 2.3M12 17.6v.1" />
        </Icon>
      </button>
    </nav>
  );
}
