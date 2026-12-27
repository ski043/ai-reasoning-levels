"use client";

import { useEffect, useState } from "react";

const PAGES: { date: string; text: string }[] = [
  {
    date: "1 January 1926, a little after one",
    text: "Room 74. The radiator knocks and the gramophone wants a new needle. At midnight, while the whole town was shouting, something went over the roofs without a sound. It was longer than the street. It was full of stars. Nobody else looked up.",
  },
  {
    date: "3 January",
    text: "The porter says it was the champagne. I had one glass. I have drawn what I saw three times, so that I cannot talk myself out of it, and pinned the drawings over the bed.",
  },
  {
    date: "14 May",
    text: "An old harbour pilot knows her. There is a note, he says, that she answers. I have had a horn made to sing it. The man at the foundry thinks I am mad. I have wired it to a button by the balcony door so that I need not freeze.",
  },
  {
    date: "1 January 1927",
    text: "She came. So close that I saw my own window in her eye. Two things I have learned: she likes the dark, and she does not mind being asked again.",
  },
  {
    date: "For whoever sleeps here after me",
    text: "Put out the lamps. Press the red button, once, and wait. Do not be frightened by the size of her. And if you can, be here at midnight.\n— Ottilie Marlow",
  },
];

export function Journal() {
  const [page, setPage] = useState(0);
  const entry = PAGES[page];
  return (
    <div className="journal">
      <div className="leaf">
        <p className="eyebrow">{entry.date}</p>
        <p className="hand">{entry.text}</p>
      </div>
      <div className="row between">
        <button className="ghost" disabled={page === 0} onClick={() => setPage(page - 1)}>
          ‹ Earlier
        </button>
        <span className="muted small">
          {page + 1} of {PAGES.length}
        </span>
        <button className="ghost" disabled={page === PAGES.length - 1} onClick={() => setPage(page + 1)}>
          Later ›
        </button>
      </div>
    </div>
  );
}

/** The painting and the sketches are drawn by the same code that hangs them on the wall. */
export function Artwork({ kind }: { kind: "painting" | "sketches" }) {
  const [images, setImages] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    void import("./engine/textures").then((textures) => {
      const makers = kind === "painting" ? [textures.painting] : [0, 1, 2].map((i) => () => textures.sketch(i));
      const drawn = makers.map((make) => {
        const texture = make();
        const url = (texture.image as HTMLCanvasElement).toDataURL();
        texture.dispose();
        return url;
      });
      if (live) setImages(drawn);
    });
    return () => {
      live = false;
    };
  }, [kind]);

  return (
    <figure className={`artwork ${kind}`}>
      <div>
        {images.map((url, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={url} alt={kind === "painting" ? "A star-filled whale above a snowy town" : `Pencil study ${i + 1} of the whale`} />
        ))}
      </div>
      <figcaption>
        {kind === "painting"
          ? "“The Visitor” — oil on canvas, O. Marlow, 1926. Look closely at the lit window."
          : "Three studies, drawn so that she could not talk herself out of it."}
      </figcaption>
    </figure>
  );
}
