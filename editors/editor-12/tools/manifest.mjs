import { newProject, makeClip, makeTitle, uid } from '../src/model.ts'
import { writeFileSync } from 'node:fs'
const media = ['Summit glow', 'Still waters', 'Timberline', 'Blue hour', 'Northern lights', 'Daybreak'].map(
  (base, index) => {
    const audio = index === 5
    return {
      id: uid(),
      name: base + (audio ? '.mp3' : '.mp4'),
      type: audio ? 'audio' : 'video',
      duration: audio ? 25 : 6,
      width: audio ? null : 1280,
      height: audio ? null : 720,
      hasAudio: audio
    }
  }
)
const project = { ...newProject('Wild Horizons', 1280, 720), id: uid(), version: 1 }
project.clips = media
  .slice(0, 5)
  .map((m, i) => ({ ...makeClip(m, i * 5), out: 5, fadeOut: i === 4 ? 0.75 : 0 }))
project.audio = [{ ...makeClip(media[5], 0), volume: 0.78, fadeIn: 0.2, fadeOut: 0.7 }]
project.titles = [
  makeTitle(0.5, {
    font: 'Lora',
    text: 'Wild Horizons',
    size: 0.126,
    y: 0.53,
    italic: true,
    bold: false,
    fadeIn: 0.45,
    fadeOut: 0.5
  }),
  makeTitle(19.2, {
    font: 'Lora',
    italic: true,
    bold: false,
    text: 'Under the stars',
    size: 0.09,
    y: 0.69,
    fadeIn: 0.5,
    fadeOut: 0.5
  })
]
writeFileSync('public/starter/manifest.json', JSON.stringify({ media, project }, null, 2))
writeFileSync('src/starter.json', JSON.stringify({ id: project.id, media: media.map((m) => m.id) }, null, 2))
