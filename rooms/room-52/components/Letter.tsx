"use client";

// The letter lying beside the snow globe.

export function Letter({ close }: { close: () => void }) {
  return (
    <div className="veil" onClick={close}>
      <article className="letter" role="dialog" aria-label="A letter for you" onClick={(e) => e.stopPropagation()}>
        <p className="salutation">Dear guest,</p>
        <p>Merry Christmas, and welcome to Room 52. The fire is lit, the cocoa is warm, and the cat has decided that the mantelpiece is hers.</p>
        <p>
          The snow globe on the table is a very good likeness of this room. So good that we have stopped asking which of the two is the
          model. Watch it while you try the light switch.
        </p>
        <p>If an enormous cat appears to be watching you through the window, please don’t worry. She only has eyes for her snow globe.</p>
        <p>
          The ledger lies open on the desk. Book a night and we hang your stocking over the fire. Ask us to hold one and we light a
          candle while you make up your mind. Should your nights be taken, your parcel waits under the tree until they come free.
        </p>
        <p>Beside the globe there is a red button. We ask you kindly not to press it. (Everyone presses it.)</p>
        <p className="signature">The Night Porter</p>
        <button type="button" onClick={close}>Fold it up</button>
      </article>
    </div>
  );
}
