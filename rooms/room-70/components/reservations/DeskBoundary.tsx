import { Component, useId, useRef, type ReactNode } from "react";
import { useModal } from "./hooks";
import paper from "./Paper.module.css";
import styles from "./Reservations.module.css";

interface DeskBoundaryProps {
  open: boolean;
  onClose(): void;
  children: ReactNode;
}

/** If the booking desk ever breaks, only the dialog is lost and not the room behind it. Opening it again starts afresh. */
export default class DeskBoundary extends Component<DeskBoundaryProps, { isBroken: boolean }> {
  state = { isBroken: false };

  static getDerivedStateFromError() {
    return { isBroken: true };
  }

  componentDidUpdate(before: DeskBoundaryProps) {
    if (this.state.isBroken && before.open !== this.props.open) this.setState({ isBroken: false });
  }

  render() {
    if (!this.state.isBroken) return this.props.children;
    return this.props.open ? <ClosedDesk onClose={this.props.onClose} /> : null;
  }
}

function ClosedDesk({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModal(dialog);
  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby={titleId}
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className={`${paper.sheet} ${styles.closedDesk}`}>
        <h2 id={titleId}>The desk is closed for a moment</h2>
        <p>Something fell over at reservations. Your bookings are safe. Please come back and ring again.</p>
        <button type="button" className={paper.primaryButton} onClick={onClose}>
          Back to the room
        </button>
      </div>
    </dialog>
  );
}
