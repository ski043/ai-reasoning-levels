"use client";

import { useEffect, useRef } from "react";

/** The letter left on the desk. */
export default function Letter({ onClose }: { onClose(): void }) {
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => page.current?.focus(), []);
  return (
    <div className="veil" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="letter" role="dialog" aria-modal="true" aria-label="A letter to tonight's guest" ref={page} tabIndex={-1}>
        <button className="close" onClick={onClose} aria-label="Put the letter down">
          ×
        </button>
        <p className="salute">To tonight&rsquo;s guest,</p>
        <p>
          You are sleeping behind the face of the great clock. I kept it for forty-one years, and on thirty-eight of those
          last nights of December, Elsa and I danced in this room at five minutes to twelve. She said the year could not
          end until the waltz had.
        </p>
        <p>The winter after she died, I built the button.</p>
        <p>
          Press it and the whole world holds its breath. The snow stops where it is, the rockets hang in the dark, and if
          you look toward the window you may see something that I have gone to see far more often than is good for a man.
        </p>
        <p>
          The hotel screwed a little brass plate under it: <em>do not stop time</em>. I let them. I will not tell you the
          same. Only promise me that you will press it again. A year that is never allowed to end can never begin.
        </p>
        <p>
          The switch by the balcony doors is for the lights. The telescope outside is mine; be gentle with it. If you wish
          to stay, write your name in the register on the desk, and if the night you want is spoken for, the porter keeps a
          waiting list. He serves it in order. I have watched him.
        </p>
        <p className="sign">
          Happy New Year,
          <br />
          Anton
        </p>
      </div>
    </div>
  );
}
