"use client";
import { useEffect, useRef } from "react";

/** The letter in the bottle on the desk. */
export function Letter({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const box = dialog.current!;
    if (open && !box.open) box.showModal();
    if (!open && box.open) box.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="letter" aria-label="A letter in a bottle" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}>
      <div className="sheet">
        <p>To whoever has the room next,</p>
        <p>The lamp winds itself now. I never found out how. You need not do a thing.</p>
        <p>Do put it out once, though, and then wait. Count to twenty. I was down here nineteen years before it occurred to me to try, and I have been sorry about those nineteen years ever since.</p>
        <p>There is a red button. I will not tell you to leave it alone. I will only say that she comes a very long way, and that she has not once been angry to find it was only us.</p>
        <p>Leave the light on for her when you go.</p>
        <p className="signed">The keeper</p>
        <button type="button" className="button plain" onClick={onClose}>Roll it up again</button>
      </div>
    </dialog>
  );
}
