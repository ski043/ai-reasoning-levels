"use client";

import { useEffect, useRef } from "react";
import { useBeside } from "./beside";

export function Letter({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const beside = useBeside(() => dialog.current?.close());
  return (
    <dialog ref={dialog} className="letter" data-panel aria-label="The keeper's letter" onClose={onClose} {...beside}>
      <article>
        <p>To whoever has the room,</p>
        <p>The rock gave way at ten past four in the morning on the ninth of November, 1897. We went down standing up, and the lamp never went out. I took that as an instruction.</p>
        <p>The knife switch by the window works it. Do put it out once. Give your eyes half a minute and you will find that we have neighbours, and that they were being polite about the light.</p>
        <p>I painted the ceiling from memory, as it stood over the rock the last night I saw it. I am sure of the stars. The pictures are my own opinion.</p>
        <p>The large visitor is Agnes. She comes for the bell, or for the waltz, or because she feels like it.</p>
        <p>As for the red button, I built that in the winter of 1903, when I missed the sky very badly. It works. Hold on to something.</p>
        <p className="signed">The Keeper</p>
        <button type="button" className="ink" onClick={() => dialog.current?.close()}>Put it back</button>
      </article>
    </dialog>
  );
}
