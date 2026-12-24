/** What the guest learns by looking closely. */
import type { HotspotId } from "@/lib/room/interior";

export const NOTES: Partial<Record<HotspotId, [title: string, text: string]>> = {
  painting: [
    "The Hill at Slack Water",
    "Oil, painted from the window seat over forty nights. Pencilled on the back: “It was nearer on the fortieth.”",
  ],
  chart: [
    "Soundings, 1887",
    "The depth contours make a long, comfortable shape, curled at one end. Someone has circled a spot twice in red ink and written “not a hill”.",
  ],
  photo: [
    "Survey party, 1902",
    "Three surveyors standing on what their notes call warm, ribbed rock. Not one of them mentions the long seam under their boots.",
  ],
  helmet: [
    "A diving helmet",
    "Left behind by the survey. The glass is scratched on the inside, as if its owner could not stop turning to look.",
  ],
  books: [
    "The shelf",
    "Tides for Beginners. A Geology of Very Large Things. Lullabies, volume two. Every mention of the word “eyelid” is underlined.",
  ],
  tea: ["Kelp tea", "Always warm, although nobody brings it. When the cup trembles, she is dreaming."],
  clock: ["Hotel time", "The hotel keeps UTC. Arrival dates and the clock on a held room are reckoned by it."],
  gauge: ["3,812 metres", "The needle has not moved since 1887, with a few exceptions, all on nights when somebody pressed something."],
  door: ["The corridor", "Rooms 12 and 14 are along there. The neighbours keep to themselves. Please let all of them sleep."],
  armchair: ["The armchair", "Deep green velvet, still holding the shape of the last guest and a bookmark at page 113."],
  chandelier: [
    "Moon jellyfish",
    "They live in blown glass and earn their keep once the lamps are out. They do not mind a gentle push.",
  ],
  bed: ["Look up", "Somebody painted the ceiling. Part of the picture only shows with the lamps off."],
};
