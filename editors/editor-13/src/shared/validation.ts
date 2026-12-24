import { validEQ } from './equalizer'
import {
  type Clip,
  type Group,
  type Media,
  type Project,
  type Title,
  endOf,
  groups,
  lengthOf,
} from './model'

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export const missing = (name: string) => new HttpError(404, name + ' was not found.')
export const invalid = (message: string) => new HttpError(400, message)

function check(value: unknown, message: string): asserts value {
  if (!value) throw invalid(message)
}
const obj = (v: unknown) => v && typeof v === 'object' && !Array.isArray(v)
const num = (v: unknown, min = 0, max = Number.MAX_SAFE_INTEGER) =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
const color = (v: unknown) => typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)
const text = (v: unknown, limit = 250) => typeof v === 'string' && v.trim().length > 0 && v.length <= limit
const optional = (v: unknown, test: (v: unknown) => unknown) => v === undefined || test(v)
const keyName = (v: unknown) => text(v) && !['__proto__', 'constructor', 'prototype'].includes(String(v))
function range(value: unknown, min: number, max: number, field: string) {
  check(
    optional(value, v => num(v, min, max)),
    field + ' must be between ' + min + ' and ' + max + '.',
  )
}
function oneOf(value: unknown, choices: string[], name: string) {
  check(
    value === undefined || (typeof value === 'string' && choices.includes(value)),
    'Choose a valid ' + name + '.',
  )
}
const isInterval = (v: unknown) =>
  Array.isArray(v) && v.length === 2 && num(v[0], 0, 1) && num(v[1], v[0], 1)
function timing(i: Clip | Title) {
  check(
    optional(i.fadeInRange, isInterval) && optional(i.fadeOutRange, isInterval),
    'Fade levels must be in order between zero and one.',
  )
  check(optional(i.groupId, keyName), 'Give each group a valid ID.')
  check(num(i.start), 'The start time must be zero or greater.')
  range(i.fadeIn, 0, 1e8, 'Fade in')
  range(i.fadeOut, 0, 1e8, 'Fade out')
  range(i.scale, 0.001, 100, 'Scale')
  range(i.opacity, 0, 1, 'Opacity')
  range(i.rotation, -36000, 36000, 'Rotation')
  range(i.x, -100, 100, 'Horizontal position')
  range(i.y, -100, 100, 'Vertical position')
  range(i.radius, 0, 10, 'Corner radius')
  if (i.motion !== undefined) {
    check(Array.isArray(i.motion), 'Motion must contain a list of keyframes.')
    let last = -1
    for (const k of i.motion) {
      check(
        obj(k) &&
          num(k.at) &&
          k.at > last &&
          optional(k.easeRange, isInterval) &&
          num(k.scale, 0.001, 100) &&
          num(k.x, -100, 100) &&
          num(k.y, -100, 100) &&
          num(k.rotation, -36000, 36000) &&
          num(k.opacity, 0, 1),
        'Keyframes must have a valid transform and be ordered in time.',
      )
      last = k.at
    }
  }
}
function validateTitle(i: Title) {
  check(
    !('mediaId' in i) && typeof i.text === 'string' && i.text.length <= 50000,
    'Titles need text up to 50,000 characters long.',
  )
  check(num(i.end) && i.end > i.start, 'A title must end after it starts.')
  check(
    num(i.x, -100, 100) && num(i.y, -100, 100) && num(i.size, 0.00001, 10),
    'Give the title a valid position and a positive size.',
  )
  check(
    color(i.color) && optional(i.background, color) && optional(i.strokeColor, color),
    'Text, stroke and background colors must be hex colors.',
  )
  range(i.stroke, 0, 2, 'Stroke')
  range(i.width, 0.0001, 100, 'Shape width')
  range(i.bgOpacity, 0, 1, 'Background opacity')
  range(i.shadow, 0, 1, 'Shadow')
  range(i.tracking, -1, 10, 'Letter spacing')
  range(i.padding, 0, 10, 'Padding')
  range(i.lineHeight, 0, 10, 'Line height')
  range(i.animationDuration, 0, 1e8, 'Animation duration')
  if (i.animationWindow !== undefined)
    check(
      obj(i.animationWindow) && num(i.animationWindow.offset) && num(i.animationWindow.duration, 1e-8),
      'Choose a valid title animation duration.',
    )
  oneOf(i.shape, ['box', 'circle', 'arrow', 'line', 'triangle', 'star', 'heart', 'ring', 'check'], 'shape')
  oneOf(i.align, ['left', 'center', 'right'], 'text alignment')
  oneOf(i.animation, ['none', 'rise', 'pop', 'slide', 'type', 'drift'], 'title animation')
}
function validateClip(i: Clip, media: Media | undefined, group: Group) {
  check(media, 'One of the media files is missing. Choose an available file.')
  check(
    group === 'audio' ? media.hasAudio : media.type !== 'audio',
    group === 'audio' ? 'This file has no audio track.' : 'Use a video or image on a picture track.',
  )
  check(num(i.in) && num(i.out) && i.out > i.in, 'The source out point must be after the in point.')
  check(num(i.volume, 0, 2), 'Volume must be between 0 and 2.')
  check(num(i.fadeIn) && num(i.fadeOut), 'Fades must be zero or greater.')
  if (media.type === 'image') check(i.in === 0, 'Image clips must start at source time zero.')
  else if (i.freeze != null) {
    check(
      group !== 'audio' && num(i.freeze, 0, media.duration!) && i.freeze < media.duration! && i.in === 0,
      'Choose a valid frame to hold.',
    )
  } else
    check(
      i.out <= media.duration! + 0.00001,
      'The selected part extends past the end of ' + media.name + '.',
    )
  range(i.speed, 0.1, 16, 'Speed')
  range(i.pan, -1, 1, 'Pan')
  range(i.trimDb, -36, 36, 'Audio trim')
  check(
    i.equalizer === undefined || validEQ(i.equalizer),
    'Check the equalizer frequencies and band gains.',
  )
  if (i.levels !== undefined) {
    check(Array.isArray(i.levels), 'Volume automation must be an array.')
    let last = -1
    for (const point of i.levels) {
      check(
        obj(point) && num(point.at) && point.at > last && num(point.value, 0, 1),
        'Volume points must be in time order and between 0 and 1.',
      )
      last = point.at
    }
  }
  range(i.brightness, 0, 5, 'Brightness')
  range(i.contrast, 0, 5, 'Contrast')
  range(i.saturation, 0, 5, 'Saturation')
  range(i.hue, -360, 360, 'Hue')
  range(i.sepia, 0, 1, 'Sepia')
  range(i.vignette, 0, 1, 'Vignette')
  range(i.blur, 0, 0.2, 'Blur')
  oneOf(i.fit, ['cover', 'contain', 'stretch'], 'sizing mode')
  oneOf(i.mask, ['circle', 'ellipse', 'diamond'], 'mask shape')
  range(i.backdrop, 0, 0.1, 'Background blur')
  if (i.chroma !== undefined) {
    const key = i.chroma
    check(
      obj(key) &&
        color(key.color) &&
        num(key.tolerance, 0, 1) &&
        num(key.softness, 0, 1) &&
        num(key.spill, 0, 1),
      'Choose a key color, tolerance, softness and spill amount.',
    )
  }
  oneOf(i.mix, ['source-over', 'multiply', 'screen', 'overlay', 'lighten', 'darken'], 'blend mode')
  if (i.crop !== undefined) {
    const c = i.crop
    check(
      obj(c) &&
        num(c.left, 0, 1) &&
        num(c.right, 0, 1) &&
        num(c.top, 0, 1) &&
        num(c.bottom, 0, 1) &&
        c.left + c.right < 1 &&
        c.top + c.bottom < 1,
      'The crop must leave some of the image visible.',
    )
  }
  if (i.transition !== undefined) {
    check(
      obj(i.transition) && i.transition.type && num(i.transition.duration, 0.00001, 60),
      'Choose a transition duration up to 60 seconds.',
    )
    oneOf(i.transition.type, ['dissolve', 'wipe', 'slide', 'zoom', 'dip', 'flash', 'iris'], 'transition')
  }
}

export function validateProject(p: Project, getMedia: (id: string) => Media | undefined) {
  check(obj(p) && text(p.name, 500), 'Name your project.')
  check(
    Number.isInteger(p.width) &&
      Number.isInteger(p.height) &&
      num(p.width, 1, 8192) &&
      num(p.height, 1, 8192) &&
      p.width * p.height <= 35_389_440,
    'Choose a positive whole-number frame size up to 8K.',
  )
  check(num(p.fps, 1, 240), 'Frame rate must be between 1 and 240 fps.')
  check(optional(p.background, color), 'Choose a hex color for the canvas.')
  range(p.masterVolume, 0, 2, 'Master volume')
  oneOf(p.quality, ['compact', 'high', 'master'], 'export quality')
  const ids = new Set<string>(),
    tracks = new Map<string, Group>()
  if (p.tracks !== undefined) {
    check(Array.isArray(p.tracks), 'Tracks must be a list.')
    for (const tr of p.tracks) {
      check(
        obj(tr) && keyName(tr.id) && !tracks.has(tr.id) && groups.includes(tr.group) && text(tr.name),
        'Each track needs a unique ID, a type and a name.',
      )
      check(
        !groups.includes(tr.id as Group) || tr.id === tr.group,
        'That track ID belongs to another track type.',
      )
      tracks.set(tr.id, tr.group)
      range(tr.volume, 0, 2, 'Track volume')
    }
  }
  if (p.bins !== undefined) {
    const keys = new Set<string>()
    check(Array.isArray(p.bins), 'Bins must be a list.')
    for (const bin of p.bins) {
      check(
        obj(bin) &&
          keyName(bin.id) &&
          !keys.has(bin.id) &&
          text(bin.name) &&
          Array.isArray(bin.items) &&
          bin.items.every(id => keyName(id) && getMedia(id)),
        'Check bin names and files. One of the sources may have been deleted.',
      )
      keys.add(bin.id)
    }
  }
  if (p.markers !== undefined)
    check(
      Array.isArray(p.markers) &&
        p.markers.every(
          m =>
            obj(m) &&
            text(m.id) &&
            typeof m.name === 'string' &&
            num(m.time) &&
            optional(m.color, color) &&
            optional(m.chapter, v => typeof v === 'boolean'),
        ),
      'Check your marker times and names.',
    )
  for (const list of [p.favorites, p.library])
    check(
      list === undefined || (Array.isArray(list) && list.every(keyName)),
      'Media lists must contain file IDs.',
    )
  for (const group of groups) {
    if (group === 'overlays' && p[group] === undefined) continue
    const list = p[group]
    check(Array.isArray(list), 'Include a ' + group + ' list, even if it is empty.')
    for (const i of list) {
      check(obj(i) && keyName(i.id) && !ids.has(i.id), 'Give each clip and title its own ID.')
      check(
        !i.track || (keyName(i.track) && (!tracks.has(i.track) || tracks.get(i.track) === group)),
        'The clip is assigned to an incompatible track.',
      )
      ids.add(i.id)
      timing(i)
      if (group === 'titles') validateTitle(i as Title)
      else {
        const c = i as Clip
        check(keyName(c.mediaId), 'Select media for each clip.')
        validateClip(c, getMedia(c.mediaId), group)
      }
      check(
        lengthOf(i) > 0 && endOf(i) <= 604800,
        'A timeline item needs a positive duration and must end within seven days.',
      )
    }
  }
  let end = 0
  for (const c of [...p.clips].sort((a, b) => a.start - b.start)) {
    check(
      c.start >= end - 1e-6,
      'Video clips on the main track cannot overlap. Move one to an overlay track.',
    )
    end = endOf(c)
  }
}
