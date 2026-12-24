import { useEffect, useRef, type ReactNode } from "react";
import { Emblem, Icon } from "./icons";

export function Dialog({
  children,
  label,
  onClose,
  className,
}: {
  children: ReactNode;
  label: string;
  onClose: () => void;
  className: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => {
      dialog.close();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={className}
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          const b = e.currentTarget.getBoundingClientRect();
          if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
            onClose();
        }
      }}
    >
      {children}
    </dialog>
  );
}

export function Help({ onClose }: { onClose: () => void }) {
  return (
    <Dialog label="Explore the suite" className="room-guide" onClose={onClose}>
      <button className="round close" onClick={onClose} aria-label="Close guide">
        <Icon name="close" />
      </button>
      <Emblem />
      <h2>Explore the suite</h2>
      <p>
        Click the lamps, window or coffee table controls. Try the bed and armchair, or ring the brass desk
        bell to plan a stay.
      </p>
      <dl>
        {[
          ["Walk", "W A S D"],
          ["Look around", "Drag or arrow keys"],
          ["Zoom", "Scroll"],
          ["Bed or armchair", "1 or 2"],
          ["Stand up", "Esc or start walking"],
          ["Visit the window", "V"],
          ["Return to the entrance", "H"],
          ["Switch the lights", "L"],
          ["Press the red button", "R"],
          ["Toggle sound", "M"],
          ["Reservations", "B"],
        ].map(([label, key]) => (
          <div key={key}>
            <dt>{label}</dt>
            <dd>{key}</dd>
          </div>
        ))}
      </dl>
      <button className="solid" onClick={onClose}>
        Back to the suite <Icon name="arrow" size={18} />
      </button>
    </Dialog>
  );
}
