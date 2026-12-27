/** The stays this guest made in this browser. Only their references are remembered here; the hotel has the rest. */
import { desk, Refused, type Booking } from "./api";

const NOTEBOOK = "paperweight-stays";

type State = { stays: Booking[]; ready: boolean };
export const NOTHING_KNOWN: State = { stays: [], ready: false };

function remembered(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(NOTEBOOK) ?? "[]");
    return Array.isArray(list) ? list.filter((id) => typeof id === "string") : [];
  } catch {
    return []; // private windows and some frames have no storage; then the stays are known until the page is closed
  }
}

class Stays {
  state = NOTHING_KNOWN;
  private ids: string[] | null = null;
  private readonly watchers = new Set<() => void>();

  watch = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => void this.watchers.delete(watcher);
  };
  read = () => this.state;

  private show(stays: Booking[]) {
    this.state = { stays, ready: true };
    this.watchers.forEach((watcher) => watcher());
  }

  private remember(ids: string[]) {
    this.ids = ids;
    try {
      localStorage.setItem(NOTEBOOK, JSON.stringify(ids));
    } catch {
      // see above
    }
  }

  /** Asks the hotel how things stand. A stay the hotel does not know is forgotten. */
  async refresh() {
    const ids = (this.ids ??= remembered());
    const found = await Promise.all(
      ids.map((id) =>
        desk.find(id).catch((error: Refused) => (error.status === 404 ? null : (this.state.stays.find((stay) => stay.id === id) ?? undefined))),
      ),
    );
    const lost = ids.filter((_, k) => found[k] === null);
    if (lost.length) this.remember(this.ids!.filter((id) => !lost.includes(id)));
    // stays that were added while the hotel was looking stay where they are
    const known = new Map(this.state.stays.map((stay) => [stay.id, stay]));
    found.forEach((stay) => stay && known.set(stay.id, stay));
    this.show(this.ids!.flatMap((id) => known.get(id) ?? []));
  }

  /** Writes down a new or changed stay. */
  keep(stay: Booking) {
    const ids = (this.ids ??= remembered());
    if (!ids.includes(stay.id)) this.remember([stay.id, ...ids]);
    const rest = this.state.stays;
    this.show(rest.some(({ id }) => id === stay.id) ? rest.map((old) => (old.id === stay.id ? stay : old)) : [stay, ...rest]);
  }

  forget(id: string) {
    this.remember((this.ids ??= remembered()).filter((other) => other !== id));
    this.show(this.state.stays.filter((stay) => stay.id !== id));
  }
}

export const stays = new Stays();
