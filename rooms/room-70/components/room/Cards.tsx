import { useEffect, useRef, type ReactNode } from "react";
import type { Picture, SpotName } from "@/lib/room/experience";
import styles from "./Cards.module.css";

interface CardProps {
  title: string;
  /** The title is only read out, because the card already shows it. */
  quietTitle?: boolean;
  wide?: boolean;
  onClose(): void;
  children: ReactNode;
}

/** A piece of hotel paper on top of the room. */
function Card({ title, quietTitle, wide, onClose, children }: CardProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    const before = document.activeElement;
    element.showModal();
    element.querySelector<HTMLElement>("[data-first]")?.focus({ preventScroll: true });
    return () => {
      element.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={styles.card}
      data-wide={wide || undefined}
      data-bare={quietTitle || undefined}
      aria-label={title}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
      onPointerDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className={styles.paper}>
        {!quietTitle && (
          <>
            <button type="button" className={styles.cross} aria-label="Close" onClick={onClose}>
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.500">
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
            <h2>{title}</h2>
          </>
        )}
        {children}
        <button type="button" className={styles.close} onClick={onClose}>
          {quietTitle ? "Step back" : "Close"}
        </button>
      </div>
    </dialog>
  );
}

const PLACES: { spot: SpotName; name: string; note: string; x: number; y: number }[] = [
  { spot: "balcony", name: "Balcony", note: "Fresh snow. The view.", x: 180, y: 26 },
  { spot: "window", name: "Balcony door", note: "The mountain, from the warm side.", x: 180, y: 104 },
  { spot: "button", name: "Red button", note: "In case midnight is late.", x: 236, y: 100 },
  { spot: "telescope", name: "Telescope", note: "Points at the summit.", x: 318, y: 112 },
  { spot: "desk", name: "Desk and Night Board", note: "See free nights, book, change or cancel.", x: 296, y: 212 },
  { spot: "switch", name: "Light switch", note: "Off improves the view.", x: 124, y: 100 },
  { spot: "gramophone", name: "Gramophone", note: "One record, a good one.", x: 148, y: 364 },
  { spot: "bed", name: "Bed", note: "Lie down for a moment.", x: 62, y: 220 },
  { spot: "armchair", name: "Armchair", note: "For waiting for midnight.", x: 62, y: 118 },
];

/** The room from above. Choosing a place walks the guest there. */
export function PlanCard({ onClose, onGo }: { onClose(): void; onGo(spot: SpotName): void }) {
  return (
    <Card title="Room plan" wide onClose={onClose}>
      <div className={styles.plan}>
        <div className={styles.map}>
          <svg viewBox="0 0 360 400" aria-hidden="true" fill="none" stroke="#2b2118" strokeWidth="1.500">
            {/* walls: 45 units are one metre */}
            <path d="M142 78H18V384H342V78H218" strokeWidth="6" strokeLinecap="square" />
            <path d="M48 78h58M254 78h58" stroke="#e8dcc0" strokeWidth="3" />
            <path d="M63 78V8H297V78" strokeWidth="2" strokeDasharray="1 5" strokeLinecap="round" />
            <path d="M142 78L133 44M218 78L227 44" strokeWidth="2" />
            <path d="M342 310V354" stroke="#7a1b2b" strokeWidth="6" />
            {/* furniture */}
            <rect x="20" y="190" width="98" height="90" rx="4" />
            <path d="M44 192V278M20 210h20v22H20M20 238h20v22H20" />
            <circle cx="62" cy="131" r="21" />
            <circle cx="107" cy="110" r="11" />
            <rect x="309" y="162" width="32" height="80" rx="2" />
            <circle cx="289" cy="207" r="11" />
            <circle cx="298" cy="117" r="9" />
            <rect x="21" y="352" width="66" height="31" />
            <rect x="119" y="362" width="61" height="21" />
            <rect x="209" y="358" width="34" height="22" />
            <rect x="119" y="153" width="153" height="108" stroke="#7a1b2b" strokeDasharray="3 3" />
          </svg>
          {PLACES.map(({ spot, x, y }, index) => (
            <button key={spot} type="button" tabIndex={-1} aria-hidden="true" style={{ left: `${(x / 360) * 100}%`, top: `${(y / 400) * 100}%` }} onClick={() => onGo(spot)}>
              {index + 1}
            </button>
          ))}
        </div>
        <ol className={styles.places}>
          {PLACES.map(({ spot, name, note }, index) => (
            <li key={spot}>
              <button type="button" data-first={index === 0 || undefined} onClick={() => onGo(spot)}>
                <strong>{name}</strong>
                <span>{note}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </Card>
  );
}

const CONTROLS: [string, string][] = [
  ["Drag", "Look around"],
  ["Click", "Walk there, or use the thing under the pointer"],
  ["W A S D", "Walk (arrow keys work too)"],
  ["Page up, down", "Look up and down"],
  ["Shift", "Hurry"],
  ["E", "Use what is in front of you"],
  ["Wheel", "Look closer"],
  ["F", "Look with the mouse without pressing a button"],
  ["L", "Lamps on or off"],
  ["B", "Reservations"],
  ["P", "Room plan"],
  ["M", "Sound on or off"],
];

export function HelpCard({ onClose, calm, onCalm }: { onClose(): void; calm: boolean; onCalm(calm: boolean): void }) {
  return (
    <Card title="Getting about" onClose={onClose}>
      <dl className={styles.controls}>
        {CONTROLS.map(([key, what]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
      <label className={styles.calm}>
        <input type="checkbox" defaultChecked={calm} onChange={(event) => onCalm(event.target.checked)} />
        Less movement, for guests who are easily seasick
      </label>
    </Card>
  );
}

const PICTURES: Record<Picture, string> = {
  canvas_rules:
    "House Rules. 1. Snow falls daily. The weather is done by hand. 2. Kindly do not tap the glass. It may tap back. 3. The Mitzihorn is dormant. Let it lie. 4. Midnight is at twelve. Should it be late, press the red button, once, and hold on to something. 5. Check-out day is free for the next guest. So is the view. The Management.",
  canvas_plan: "In case of shaking: 1. Put down your glass. 2. Hold on to something that is screwed to the floor. 3. Wait for the snow to settle. 4. Wish everybody a happy new year.",
  canvas_poster: "A travel poster for the Mitzihorn, a dark mountain with two pointed peaks.",
  canvas_founder: "Portrait of the Founder, a black cat. Resting nearby.",
  canvas_print1: "Botanical print of the local fir. Abies scopula, the bottle-brush fir. Hardy, evergreen, on a small wooden base.",
  canvas_print2: "Print of the local snow, much enlarged.",
  canvas_hanger: "Door hanger: Please do not shake.",
  canvas_card: "Good evening. Your mountain has been quiet all day. Please keep it that way. Happy new year, should it come.",
};

/** Something from the wall, held close to the eyes. */
export function PictureCard({ name, canvas, onClose }: { name: Picture; canvas: HTMLCanvasElement; onClose(): void }) {
  const copy = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const target = copy.current!;
    target.width = canvas.width;
    target.height = canvas.height;
    target.getContext("2d")!.drawImage(canvas, 0, 0);
  }, [canvas]);
  return (
    <Card title={PICTURES[name]} quietTitle onClose={onClose}>
      <canvas ref={copy} className={styles.picture} role="img" aria-label={PICTURES[name]} />
    </Card>
  );
}
