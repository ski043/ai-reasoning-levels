/** What the mice know about everything the big guests lost. The key is the name of the object in the 3D room. */
export interface Story {
  name: string;
  /** Verb shown next to the pointer. */
  verb: string;
  lost: string;
  text: string;
}

const look = (name: string, lost: string, text: string): Story => ({ name, verb: "Look", lost, text });

export const STORIES = {
  bed: look("The bed", "Brisling tin. Left in Room 8 after a picnic, 1937", "It took eleven mice and a Sunday to get it through the wall. The smell of fish left around 1941."),
  seat: look("The window seat", "Matchbox and pincushion. The bar, 1952", "Best seat in the hotel. Three of the pins are still in it, so please sit towards the left."),
  stamps: look("The gallery", "Five stamps on a letter nobody collected, 1948", "The lady in profile is our great-great-grandmother. She insists that the nose is wrong."),
  tree: look("Our tree", "The tip of the big one, 1 December, about a quarter past four", "It fell off while they were carrying it in. We like to think it jumped."),
  notice: look("House rules", "Rubber stamp and one lobby carpet, 1919", "Printed after midnight, letter by letter, by a mouse running from the ink pad to the paper and back."),
  keys: look("The other rooms", "Nine small keys, 1908 to 1983. Two hang behind the tree", "Nobody ever came back for them. We have never found the locks either, and we have looked."),
  bath: look("The bath", "Teacup. Room 31, 1926", "It cracked when its owner heard some very good news. We mended it with gold, because of the news."),
  cards: look("The folding screen", "Three cards from an unfinished game. Smoking room, 1912", "Somebody was about to win. The other forty-nine are still upset about it."),
  watch: look("The clock", "Pocket watch. Room 19, 1911", "It stopped once. We asked it nicely. It shows your own time, wherever you have come from."),
  stove: look("The stove", "Cocoa tin. Night kitchen, 1959", "One tea light heats the whole suite until breakfast, and everything smells faintly of chocolate."),
  mantel: look("The mantelpiece", "School ruler. Edith, aged nine, 1933", "She measured everything in the hotel with it, including the cat. She came back later. See the postcard."),
  ring: look("The ring", "Wedding ring. Room 12, Christmas 1961", "We kept it safe, just as they asked. Every year we put it under their pillow, and every year they leave it by the mouse hole again, with a crumb of cake. They say this room needs it more."),
  stockings: look("The stockings", "Three glove fingers. Cloakroom, every winter since 1920", "It is always the left glove. Nobody knows why."),
  chandelier: look("The chandelier", "Crystal earring. Ballroom, New Year's Eve 1928", "She danced until four and never missed it. It has not stopped dancing since."),
  mouse: { name: "Pim", verb: "Rock the cradle", lost: "Not lost. Eleven days old", text: "Not a creature is stirring. Please help us keep it that way." },
  chair: look("The armchair", "Champagne cork and cage. Ballroom, the first minute of 1961", "It arrived through the air. It is the only piece of furniture that delivered itself."),
  cane: look("The coat stand", "Candy cane. This morning", "We are not proud of how quickly we got to it."),
  postcard: look("The postcard", "Posted in 1961, delivered by draught", "It came in under the front door and slid all the way to ours. We read it aloud every Christmas Eve, and every year somebody has something in their eye."),
  luggage: look("Left luggage", "A marble, a knight and one piece of a jigsaw", "Somewhere upstairs is a puzzle of a snowy village with a hole in the middle."),
  door: { name: "The door", verb: "Knock", lost: "Door hanger. Room 40, 1974", text: "The most important house rule. It is printed on the door, and it keeps the vacuum cleaner out." },
  window: { name: "The window", verb: "Look out", lost: "Always been here. We only added the glass", text: "Every guest asks how tall the tree is. We have never got to the end of it." },
} satisfies Record<string, Story>;

export type StoryName = keyof typeof STORIES;

/** Things that do something instead of telling a story. */
export const ACTIONS: Record<string, { name: string; verb: string }> = {
  switch: { name: "Light switch", verb: "Click" },
  button: { name: "Night porter", verb: "Ring once" },
  book: { name: "Guest register", verb: "Book a stay" },
  bell: { name: "Reception", verb: "Ring" },
  drawers: { name: "Nights", verb: "Choose a night" },
};

export const isStory = (name: string): name is StoryName => name in STORIES;
export const STORY_COUNT = Object.keys(STORIES).length;
