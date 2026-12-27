/**
 * What the picture and the page around it tell each other. This outlives the picture: when the graphics card gives
 * up, or was never there, the front desk stays open.
 */
export type DeskPage = "book" | "stays";
export type Note = { key: number; text: string; offer?: { label: string; act: () => void } };

export type State = {
  phase: "loading" | "title" | "diving" | "room" | "failed";
  /** The visitor has stepped inside, so the title is not needed again. */
  entered: boolean;
  /** How much has been loaded, 0 to 1. */
  progress: number;
  problem: string;
  /** What lies under the pointer, or in the middle of the picture for people who use the keyboard. */
  hover: { name: string; does: string } | null;
  keyboard: boolean;
  note: Note | null;
  posture: "standing" | "leaning" | "lying" | "sitting";
  desk: DeskPage | null;
  guide: boolean;
  lampOn: boolean;
  muted: boolean;
  /** The visitor has looked around and walked, and needs no more help with that. */
  knowsHow: boolean;
  /** Something is going on that no hint should get in the way of. */
  surprise: boolean;
};

export const BEFORE: State = {
  phase: "loading", entered: false, progress: 0, problem: "", hover: null, keyboard: false, note: null, posture: "standing",
  desk: null, guide: false, lampOn: true, muted: false, knowsHow: false, surprise: false,
};

export class Front {
  state = BEFORE;
  private readonly watchers = new Set<() => void>();
  private notes = 0;

  watch = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => void this.watchers.delete(watcher);
  };
  read = () => this.state;

  show(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.watchers.forEach((watcher) => watcher());
  }
  /** A line of text at the bottom, for as long as it takes to read it. */
  say(text: string, offer?: Note["offer"]) {
    this.show({ note: { key: ++this.notes, text, offer } });
  }
  openDesk(desk: DeskPage | null) {
    this.show({ desk, hover: null, guide: false });
  }
}
