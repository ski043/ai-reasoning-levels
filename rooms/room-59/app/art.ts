import * as T from 'three'
let seed = 59
export const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647
export const tau = Math.PI * 2
export function paint(
  w: number,
  h: number,
  draw: (c: CanvasRenderingContext2D) => void,
) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const t = new T.CanvasTexture(canvas)
  t.colorSpace = T.SRGBColorSpace
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.anisotropy = 4
  return t
}
export function surface(color: string, wood = false) {
  return paint(512, 512, (c) => {
    c.fillStyle = color
    c.fillRect(0, 0, 512, 512)
    for (let i = 0; i < 16000; i++) {
      c.fillStyle = rand() < 0.5 ? '#ffcc8812' : '#18091019'
      c.fillRect(
        rand() * 512,
        rand() * 512,
        wood ? rand() * 144 : 2,
        rand() * 2,
      )
    }
    if (!wood)
      for (let i = 0; i < 512; i += 3) {
        c.fillStyle = '#16061118'
        c.fillRect(i, 0, 1, 512)
        c.fillRect(0, i, 512, 1)
      }
  })
}
export function waves() {
  return paint(512, 512, (c) => {
    c.fillStyle = '#a02f1c'
    c.fillRect(0, 0, 512, 512)
    for (let y = 0; y <= 544; y += 32)
      for (let x = -64; x <= 576; x += 128) {
        c.fillStyle = '#a02f1c'
        c.strokeStyle = '#ffcc7699'
        c.lineWidth = 2
        for (let r = 64; r > 0; r -= 10) {
          c.beginPath()
          c.arc(x + (y % 64) * 2, y, r, Math.PI, tau)
          c.fill()
          c.stroke()
        }
      }
  })
}
export function glow() {
  return paint(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, '#fff')
    g.addColorStop(0.22, '#ffffff76')
    g.addColorStop(1, '#ffffff00')
    c.fillStyle = g
    c.fillRect(0, 0, 128, 128)
  })
}
// Cylindrical ink landscape. The distant shoreline is reflected across the lake.
export function landscape() {
  return paint(8192, 2048, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 1080)
    ;['#030926', '#102459', '#285298', '#b584af', '#ffb88b'].forEach((v, i) =>
      g.addColorStop([0, 0.46, 0.75, 0.94, 1][i], v),
    )
    c.fillStyle = g
    c.fillRect(0, 0, 8192, 2048)
    function dot(x: number, y: number, r: number, color: string) {
      c.fillStyle = color
      c.beginPath()
      c.arc(x, y, r, 0, tau)
      c.fill()
    }
    for (let i = 0; i < 6500; i++)
      dot(rand() * 8192, rand() * 980, rand() * 1.6, '#fff8dcbc')
    const mx = 3890,
      my = 826
    const halo = c.createRadialGradient(mx, my, 78, mx, my, 360)
    halo.addColorStop(0, '#ffe3acaa')
    halo.addColorStop(0.3, '#ffd5b934')
    halo.addColorStop(1, '#fff0cc00')
    c.fillStyle = halo
    c.fillRect(mx - 360, my - 360, 720, 720)
    dot(mx, my, 87, '#fff4cc')
    for (let i = 0; i < 400; i++) {
      let x = rand() * 8192,
        y = 765 + rand() * 250
      c.fillStyle = '#ffd4d32d'
      c.fillRect(x, y, rand() * 160, rand() * 3)
    }
    for (let j = 0; j < 5; j++) {
      const base = 955 + j * 31
      c.fillStyle = ['#7775a7', '#555789', '#353f76', '#21305c', '#101b3c'][j]
      c.beginPath()
      c.moveTo(0, 1140)
      for (let x = 0; x <= 8192; x += 2) {
        const a = (x * tau) / 8192
        let y =
          base +
          Math.cos(a * 11 + j * 4) * 52 +
          Math.sin(a * 26 + j) * 26 +
          Math.sin(a * 71 + j * 5) * 11 +
          Math.cos(a * 187) * 4
        if (j > 2) y += rand() * 14
        c.lineTo(x, Math.min(1102, y))
      }
      c.lineTo(8192, 1140)
      c.fill()
    }
    for (let i = 0; i < 1250; i++) {
      const x = rand() * 8192,
        y = 1098 - rand() * 25
      c.fillStyle = '#101933'
      c.fillRect(x, y, 23, 1110 - y)
      for (let k = 0; k < 4; k++)
        if (rand() > 0.4) {
          c.fillStyle = rand() > 0.5 ? '#ffc16a' : '#ffeed2'
          c.fillRect(x + k * 5, y + 4, 3, 3)
        }
    }
    function pagoda(x: number, y: number, s: number) {
      c.save()
      c.translate(x, y)
      c.scale(s, s)
      c.fillStyle = '#0c122b'
      c.fillRect(-1, -198, 2, 198)
      for (let i = 0; i < 5; i++) {
        c.save()
        c.translate(0, -i * 29)
        c.scale(1 - i * 0.095, 1)
        c.fillStyle = '#10142c'
        c.fillRect(-28, -27, 56, 34)
        for (let k = -24; k < 26; k += 7) {
          c.fillStyle = '#ffbc5c'
          c.fillRect(k, -21, 4, 12)
        }
        c.fillStyle = '#0c122b'
        c.beginPath()
        c.moveTo(-57, -34)
        c.quadraticCurveTo(-32, -20, 0, -54)
        c.quadraticCurveTo(32, -20, 57, -34)
        c.quadraticCurveTo(40, -13, -57, -26)
        c.fill()
        c.restore()
      }
      c.restore()
    }
    pagoda(4050, 1100, 1)
    pagoda(4620, 1097, 0.7)
    const water = c.createLinearGradient(0, 1105, 0, 1750)
    water.addColorStop(0, '#455289')
    water.addColorStop(1, '#091835')
    c.fillStyle = water
    c.fillRect(0, 1105, 8192, 950)
    for (let y = 1106; y < 1700; y += 2) {
      c.globalAlpha = 0.38 * Math.exp(-(y - 1106) / 350)
      c.drawImage(c.canvas, 0, 2210 - y, 8192, 2, rand() * 26 - 13, y, 8192, 2)
    }
    c.globalAlpha = 1
    for (let i = 0; i < 21000; i++) {
      let x = rand() * 8192,
        y = 1106 + rand() * 540
      c.fillStyle = '#a7caff2a'
      if (i < 850) {
        x = mx + (rand() - 0.5) * (rand() * 260 + 30)
        c.fillStyle = '#ffdda275'
      }
      c.fillRect(x, y, rand() * 32, 1 + rand() * 2)
    }
  })
}
export function scroll() {
  return paint(700, 1000, (c) => {
    c.fillStyle = '#192836'
    c.fillRect(0, 0, 700, 1000)
    c.strokeStyle = '#dba25c'
    for (let k = 0; k < 110; k++) {
      c.beginPath()
      c.arc(k < 65 ? 300 : 450, k < 65 ? 360 : 700, k * 7, 0, tau)
      c.stroke()
    }
    function koi(x: number, y: number, r: number, color: string) {
      c.save()
      c.translate(x, y)
      c.rotate(r)
      c.fillStyle = color
      c.beginPath()
      c.moveTo(0, -235)
      c.bezierCurveTo(-120, -235, -100, -80, -67, 6)
      c.quadraticCurveTo(-38, 93, 0, 130)
      c.quadraticCurveTo(37, 197, -58, 266)
      c.quadraticCurveTo(13, 248, 38, 207)
      c.quadraticCurveTo(67, 229, 117, 211)
      c.quadraticCurveTo(54, 187, 35, 130)
      c.bezierCurveTo(15, 80, 137, -235, 0, -235)
      c.fill()
      for (const sign of [-1, 1]) {
        c.save()
        c.scale(sign, 1)
        c.beginPath()
        c.moveTo(52, -102)
        c.quadraticCurveTo(150, -73, 143, 5)
        c.quadraticCurveTo(74, -5, 40, -35)
        c.fill()
        c.fillStyle = '#121b24'
        c.beginPath()
        c.arc(62, -179, 8, 0, tau)
        c.fill()
        c.restore()
      }
      c.fillStyle = '#c4381a'
      for (const [x, y, r] of [
        [0, -167, 42],
        [-34, -56, 41],
        [15, 22, 25],
      ]) {
        c.beginPath()
        c.arc(x, y, r, 0, tau)
        c.fill()
      }
      c.restore()
    }
    koi(218, 398, 0.43, '#fbe7be')
    koi(483, 610, 3.48, '#ffaf42')
    for (let i = 0; i < 90000; i++) {
      c.fillStyle = '#f3bc6222'
      c.fillRect(rand() * 700, rand() * 1000, 2, 2)
    }
  })
}
