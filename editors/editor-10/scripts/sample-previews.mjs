import { rmSync, readFileSync } from 'node:fs'
import { generate } from '../server/media.mjs'
const { assets } = JSON.parse(readFileSync('sample/manifest.json'))
for (const item of assets) {
  for (const key of item.hasAudio ? ['peaks.json'] : ['poster.jpg', 'strip.jpg']) {
    rmSync('sample/' + item.file + '.' + key, { force: true })
    await generate('sample/' + item.file, { item }, key)
  }
}
