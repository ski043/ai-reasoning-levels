import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { inspect, waveform, filmstrip } from '../src/server/media'
import { sounds } from '../src/shared/sounds'
import { type Asset } from '../src/shared/model'
const names = [
  'Summit.mp4',
  'Pine Road.mp4',
  'The Trail.mp4',
  'Glacier Lake.mp4',
  'Ridgeline.mp4',
  'Golden Hour.mp4',
  'Cloud Cover.mp4',
  'Ascent.mp4',
]
const catalog: { file: string; asset: Asset }[] = []
mkdirSync('starter/thumbs', { recursive: true })
async function add(file: string, id: string, name: string, sound?: string) {
  const base = 'starter/thumbs/' + id
  const path = 'starter/' + file
  const asset = await inspect(path, id, name, statSync(path).size, base + '.poster.jpg')
  if (asset.type === 'video') {
    asset.starter = true
    asset.thumbs = await filmstrip(asset, path, base + '.strip.jpg')
  }
  if (sound) asset.sound = sound
  if (asset.hasAudio) {
    await waveform(asset, path, base + '.wave.json')
    asset.waveform = true
  }
  console.log(file, asset.duration)
  catalog.push({ file, asset })
}
const files = readdirSync('starter')
  .filter(k => k.endsWith('.mp4'))
  .sort()
for (const [n, file] of files.entries()) await add(file, 'footage-' + n, names[n])
for (const sound of sounds)
  await add('sounds/' + sound.id + '.m4a', 'sound-' + sound.id, sound.name + '.m4a', sound.id)
writeFileSync('starter/catalog.json', JSON.stringify(catalog, null, 2) + '\n')
