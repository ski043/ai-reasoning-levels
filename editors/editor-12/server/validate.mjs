export function check(condition, message, status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0
const color = (value) => typeof value === 'string' && /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)
const between = (value, min, max) => Number.isFinite(value) && value >= min && value <= max
const seconds = (value) => between(value, 0, 2147483647)
const epsilon = 1e-6

function optionalNumber(item, field, min, max) {
  if (item[field] !== undefined) {
    check(between(item[field], min, max), `${field} must be between ${min} and ${max}.`)
  }
}

function flags(item, fields) {
  for (const field of fields) {
    check(item[field] === undefined || typeof item[field] === 'boolean', `${field} must be true or false.`)
  }
}

function fades(item, length, optional = false) {
  for (const key of ['fadeIn', 'fadeOut']) {
    if (optional && item[key] === undefined) continue
    check(between(item[key], 0, length + epsilon), 'Fades must fit inside the item.')
  }
}

// Keep unknown properties intact. The stored document is also the render snapshot.
export function validateProject(project, getMedia) {
  check(object(project) && nonempty(project.name), 'Give the project a name.')
  check(
    ['width', 'height'].every((k) => Number.isInteger(project[k]) && between(project[k], 1, 16384)) &&
      project.width * project.height <= 33554432,
    'Use whole, positive dimensions up to 8K.'
  )
  check(between(project.fps, 0.1, 240), 'Choose a frame rate from 0.1 to 240 fps.')
  for (const key of ['clips', 'audio', 'titles', 'overlays', 'markers']) {
    if ((key === 'overlays' || key === 'markers') && project[key] === undefined) continue
    check(Array.isArray(project[key]), `The project must include a list of ${key}.`)
  }

  const ids = new Set()
  const media = new Map()
  const intervals = []
  function itemId(item) {
    check(object(item) && nonempty(item.id) && !ids.has(item.id), 'Each timeline item needs a unique ID.')
    ids.add(item.id)
  }

  for (const lane of ['clips', 'audio', 'overlays']) {
    for (const clip of project[lane] ?? []) {
      itemId(clip)
      check(nonempty(clip.mediaId), 'A clip is missing its media ID.')
      const source = media.get(clip.mediaId) ?? getMedia(clip.mediaId)
      check(source, 'One of the source files is no longer in the library.')
      media.set(clip.mediaId, source)
      if (lane === 'audio') check(source.hasAudio, 'Choose a source with audio for the audio track.')
      else check(source.type !== 'audio', 'Use a video or image on the picture track.')
      check(
        seconds(clip.start) && seconds(clip.in) && seconds(clip.out) && clip.out > clip.in,
        'Clip times must be nonnegative and the out point must follow the in point.'
      )
      if (source.type === 'image') check(clip.in === 0, 'An image must have an in point of zero.')
      else check(clip.out <= source.duration + epsilon, `A clip extends past the end of ${source.name}.`)
      check(between(clip.volume, 0, 2), 'Volume must be between 0 and 2.')
      optionalNumber(clip, 'speed', 0.25, 4)
      optionalNumber(clip, 'scale', 0.1, 5)
      optionalNumber(clip, 'rotation', -180, 180)
      for (const key of ['opacity', 'x', 'y']) optionalNumber(clip, key, 0, 1)
      for (const key of ['brightness', 'contrast', 'saturation']) optionalNumber(clip, key, 0, 2)
      flags(clip, ['muted', 'flipX'])
      if (lane === 'clips' && clip.transition !== undefined) {
        const transition = clip.transition
        check(
          object(transition) &&
            ['dissolve', 'wipe', 'dip'].includes(transition.type) &&
            between(transition.duration, 0.01, 5),
          'Choose a dissolve, wipe or dip between 0.01 and 5 seconds long.'
        )
      }
      const length = (clip.out - clip.in) / (clip.speed ?? 1)
      fades(clip, length)
      if (lane === 'clips') intervals.push([clip.start, clip.start + length])
    }
  }

  intervals.sort((a, b) => a[0] - b[0])
  for (let i = 1; i < intervals.length; i++) {
    check(intervals[i][0] >= intervals[i - 1][1] - epsilon, 'Clips on the main track cannot overlap.')
  }

  for (const title of project.titles) {
    itemId(title)
    check(typeof title.text === 'string', 'A title needs text.')
    check(
      seconds(title.start) && seconds(title.end) && title.end > title.start,
      'The end of each title must follow its start.'
    )
    check(between(title.x, 0, 1) && between(title.y, 0, 1), 'Title positions must be between 0 and 1.')
    check(
      Number.isFinite(title.size) && title.size > 0 && title.size <= 1,
      'Title size must be above 0 and at most 1.'
    )
    check(color(title.color), 'Use a hex color for title text.')
    if (title.background) check(color(title.background), 'Use a hex color for the title background.')
    if (title.font !== undefined) {
      check(
        ['Inter', 'Barlow Condensed', 'Lora', 'Space Mono'].includes(title.font),
        'Choose an available typeface.'
      )
    }
    flags(title, ['bold', 'italic', 'shadow'])
    fades(title, title.end - title.start, true)
  }
  for (const marker of project.markers ?? []) {
    itemId(marker)
    check(seconds(marker.time) && typeof marker.label === 'string', 'A marker needs a time and a label.')
  }
  return [...media.keys()]
}
