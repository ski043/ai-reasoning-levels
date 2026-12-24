// Other words people search for, by the ids of the catalogues.
type Words = Record<string, string>;

const TRANSITION_WORDS: Words = {
  dissolve: 'crossfade fade mix blend smooth', 'dip-black': 'fade out in dark night', 'dip-white': 'fade flash bright memory', blur: 'soft dreamy focus', luma: 'burn light dark', sound: 'audio crossfade blend smooth hard cut',
  wipe: 'side line', diagonal: 'corner slant', clock: 'radial circle time', blinds: 'stripes window lines', tiles: 'mosaic squares checker', slide: 'move over cover', push: 'move side',
  reveal: 'uncover move', whip: 'swipe fast pan camera', doors: 'split open', slices: 'strips cut', roll: 'up scroll vertical', 'zoom-in': 'punch closer', 'zoom-out': 'away back',
  'fly-through': 'warp tunnel', spin: 'rotate turn', flip: 'card rotate 3d', circle: 'iris round close', diamond: 'iris shape', heart: 'love shape', star: 'shape', flash: 'white bright camera beat',
  'light-leak': 'warm sun film orange', 'film-burn': 'fire orange old', glitch: 'digital error noise broken', pixelate: 'mosaic blocks game', static: 'tv noise television', 'colour-split': 'color rgb chromatic',
};

const EFFECT_WORDS: Words = {
  blur: 'gaussian soft defocus', 'motion-blur': 'speed direction', 'zoom-blur': 'radial speed', 'tilt-shift': 'tilt shift toy small', sharpen: 'sharp crisp detail clear', 'soft-focus': 'dream beauty skin smooth',
  glow: 'bloom shine light', 'light-leak': 'sun warm film flare', vignette: 'dark corners edges', strobe: 'flash blink beat party', 'neon-edges': 'outline lines glow', grain: 'noise film texture',
  'old-film': 'vintage scratches dust retro silent', letterbox: 'black bars widescreen cinema 2.39', vhs: 'retro tape camcorder eighties 80s nineties 90s', scanlines: 'tv monitor crt retro',
  'rgb-split': 'chromatic aberration color', glitch: 'digital error broken hacker', pixelate: 'mosaic censor game 8-bit blocks', mono: 'grayscale greyscale grey bw monochrome', duotone: 'two tone gradient color poster',
  posterise: 'posterize reduce color', invert: 'inverse x-ray colours', stencil: 'threshold black white cutout', comic: 'halftone dots print pop art', shake: 'handheld earthquake wobble impact',
  'zoom-pulse': 'beat bounce punch', wave: 'ripple water wobble', mirror: 'reflect symmetry', kaleidoscope: 'symmetry pattern', tiles: 'grid repeat split screen', outline: 'border cutout stroke',
};

const LOOK_WORDS: Words = {
  crisp: 'sharp contrast clear', airy: 'light white soft', vivid: 'saturated strong colour color', 'warm-home': 'cosy cozy orange', 'clean-cool': 'blue tech neutral', 'portrait-160': 'skin natural', 'golden-400': 'warm sun',
  'street-800': 'tungsten night', 'slide-50': 'strong colour landscape', 'soft-negative': 'pastel', cross: 'green strong', 'teal-orange': 'hollywood movie cinematic', blockbuster: 'movie cinematic action',
  drama: 'dark contrast serious', bleach: 'desaturated gritty war', nordic: 'cold blue grey', desert: 'warm sand yellow', moonlight: 'night blue dark', 'neon-city': 'night pink blue', code: 'hacker matrix',
  romance: 'pink soft love wedding', 'faded-summer': 'matte washed holiday', 'super-8': 'retro film camera', instant: 'polaroid retro', seventies: '70s retro brown', sepia: 'old brown western', silver: 'black white bw grey',
  noir: 'black white bw dark contrast crime', 'matte-mono': 'black white bw soft', 'red-filter': 'black white bw sky dark', autumn: 'fall orange leaves', mint: 'green fresh', berry: 'purple pink', cyber: 'blue pink tech', infrared: 'pink trees strange',
};

const SFX_WORDS: Words = {
  'whoosh-soft': 'swoosh transition move air', 'whoosh-fast': 'swoosh transition quick', 'whoosh-deep': 'swoosh transition big cinematic', 'swoosh-up': 'rise whoosh', 'swoosh-down': 'fall whoosh',
  pop: 'appear bubble plop', bubble: 'water plop', click: 'button tap press', shutter: 'photo picture snap', typing: 'keys computer text', ding: 'bell correct idea', success: 'win correct right done',
  error: 'wrong fail no buzzer', notification: 'message phone alert', 'cash-register': 'money sale cha-ching kaching', coin: 'money game collect', bleep: 'swear curse mute tv', boom: 'explosion impact bass cinematic',
  hit: 'fight slap impact', 'sub-drop': 'bass fall', 'drum-roll': 'wait announce', riser: 'build up tension rise', suspense: 'dark horror tension', heartbeat: 'tension pulse', 'tick-tock': 'time wait',
  'record-scratch': 'stop wait dj freeze', 'tape-stop': 'slow down end', rewind: 'back tape', glitch: 'digital error broken', 'vinyl-crackle': 'record old noise lofi', applause: 'clapping crowd bravo',
  sparkle: 'magic shine glitter', 'sad-trombone': 'fail wah lose joke', 'air-horn': 'party meme mlg',
};

/** By category: what a style is good for. */
const TITLE_CATEGORY_WORDS: Words = {
  Basics: 'text plain simple', Headlines: 'title heading big intro opener', 'Lower thirds': 'name person interview job bottom left', Captions: 'subtitle speech words', Social: 'subscribe like follow tiktok shorts instagram', Fun: 'comic playful party',
};

export const wordsFor = {
  transition: (id: string) => TRANSITION_WORDS[id] ?? '',
  effect: (id: string) => EFFECT_WORDS[id] ?? '',
  look: (id: string) => LOOK_WORDS[id] ?? '',
  sfx: (id: string) => SFX_WORDS[id] ?? '',
  titles: (category: string) => TITLE_CATEGORY_WORDS[category] ?? '',
};
