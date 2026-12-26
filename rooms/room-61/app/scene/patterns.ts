import { paint, pi, randomSequence, tau, mat, satin, velvet, lacquer } from "./craft"

type C = CanvasRenderingContext2D
function circle(c: C, x: number, y: number, r: number) {
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.stroke()
}
export function star(c: C, x: number, y: number, s: number, n = 4) {
  c.beginPath()
  for (let i = 0; i < 2 * n; i++) {
    const a = (i * pi) / n,
      r = i % 2 ? s * 0.24 : s
    c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
  }
  c.closePath()
  c.fill()
}
function grain(c: C, w: number, h: number, strength: number) {
  const rand = randomSequence(w)
  const image = c.getImageData(0, 0, w, h)
  for (let i = 0; i < image.data.length; i += 4) {
    const v = (rand() - 0.5) * strength
    for (let j = 0; j < 3; j++) image.data[i + j] += v
  }
  c.putImageData(image, 0, 0)
}
export function parquet() {
  const rand = randomSequence(515)
  return mat(
    0xffffff,
    lacquer,
    paint(2048, 2048, (c, w, h) => {
      c.fillStyle = "#24131a"
      c.fillRect(0, 0, w, h)
      c.translate(w / 2, h / 2)
      c.rotate(pi / 4)
      for (let y = -36; y < 36; y++)
        for (let j = -5; j < 5; j++)
          for (let k = 0; k < 2; k++) {
            const x = j * 10 + (y % 10)
            c.save()
            c.translate(x * 46, y * 46)
            if (k) {
              c.translate(5 * 46, 46)
              c.rotate(-pi / 2)
            }
            const value = rand()
            c.fillStyle = `hsl(${18 + rand() * 7}, ${40 + rand() * 14}%,${19 + value * 14}%)`
            c.fillRect(0.8, 0.8, 228.5, 44.5)
            for (let i = 0; i < 45; i++) {
              c.fillStyle = rand() < 0.44 ? "#ffbd6815" : "#21000d30"
              c.fillRect(rand() * 110, 1 + rand() * 43, rand() * 118, rand() * 2)
            }
            c.fillStyle = "#ffcb832f"
            c.fillRect(1, 1, 228, 1.3)
            c.restore()
          }
      c.resetTransform()
      grain(c, w, h, 8)
    }),
  )
}

export function carpet() {
  return mat(
    0xffffff,
    velvet,
    paint(2048, 2048, (c, w, h) => {
      c.translate(1024, 1024)
      const gradient = c.createRadialGradient(0, 0, 0, 0, 0, 1024)
      gradient.addColorStop(0, "#266977")
      gradient.addColorStop(0.63, "#183c51")
      gradient.addColorStop(1, "#122034")
      c.fillStyle = gradient
      c.beginPath()
      c.arc(0, 0, 1022, 0, tau)
      c.fill()
      for (const [r, size] of [
        [1012, 20],
        [990, 4],
        [935, 3],
        [926, 6],
        [893, 6],
        [870, 3],
        [795, 4],
        [360, 5],
        [348, 3],
        [247, 7],
        [108, 4],
      ]) {
        c.lineWidth = size
        c.strokeStyle = "#eeb472"
        circle(c, 0, 0, r)
      }
      for (let i = 0; i < 128; i++) {
        c.rotate(tau / 128)
        c.fillStyle = "#ffd58e"
        star(c, 0, 962, i % 2 ? 7 : 18)
        c.lineWidth = 2
        c.strokeStyle = "#b28447"
        c.beginPath()
        c.moveTo(0, 925)
        c.lineTo(21, 891)
        c.stroke()
        c.strokeStyle = "#c0915688"
        c.beginPath()
        c.moveTo(0, 365)
        c.lineTo(0, 790)
        c.stroke()
        if (i % 4 === 0) {
          c.lineWidth = 4
          c.strokeStyle = "#f1b662"
          c.beginPath()
          c.moveTo(0, 875)
          c.lineTo(-78, 788)
          c.lineTo(0, 358)
          c.lineTo(78, 788)
          c.closePath()
          c.stroke()
          c.strokeStyle = "#ffc77c"
          c.lineWidth = 2
          circle(c, 0, 818, 24)
          c.fillStyle = "#fdd494"
          star(c, 0, 818, 22)
          star(c, 0, 307, 23)
          c.beginPath()
          c.moveTo(0, 390)
          c.quadraticCurveTo(126, 785, 0, 782)
          c.quadraticCurveTo(-126, 785, 0, 390)
          c.stroke()
        }
        if (i % 8 === 0) {
          c.fillStyle = i % 16 ? "#bb773c" : "#fcd38d"
          c.beginPath()
          c.moveTo(-41, 180)
          c.lineTo(0, i % 16 ? 422 : 640)
          c.lineTo(41, 180)
          c.lineTo(0, 49)
          c.fill()
        }
      }
      star(c, 0, 0, 195, 8)
      c.resetTransform()
      grain(c, w, h, 36)
    }),
  )
}

export function textile(color = "#104651") {
  return mat(
    0xffffff,
    satin,
    paint(512, 512, (c, w, h) => {
      c.fillStyle = color
      c.fillRect(0, 0, w, h)
      for (let i = 0; i < 6; i++) {
        c.strokeStyle = i % 2 ? "#ffde9a" : "#af7640"
        c.lineWidth = i < 2 ? 6 : 2
        c.strokeRect(16 + i * 6, 16 + i * 6, 480 - i * 12, 480 - i * 12)
      }
      c.translate(256, 256)
      c.strokeStyle = "#dca153"
      c.fillStyle = "#ffd990"
      circle(c, 0, 0, 60)
      circle(c, 0, 0, 67)
      star(c, 0, 0, 55, 8)
      for (let i = 0; i < 32; i++) {
        c.rotate(pi / 16)
        c.beginPath()
        c.moveTo(0, 70)
        c.lineTo(0, i % 4 === 0 ? 177 : 120)
        c.stroke()
        if (i % 4 === 0) star(c, 0, 186, 18)
      }
      c.resetTransform()
      grain(c, w, h, 18)
    }),
  )
}

export function label(text: string, bg: string, fg: string, font: number, style = satin) {
  return mat(
    0xffffff,
    style,
    paint(768, 224, (c, w, h) => {
      c.fillStyle = bg
      c.fillRect(0, 0, w, h)
      c.strokeStyle = fg
      c.fillStyle = fg
      c.lineWidth = 5
      c.strokeRect(10, 10, w - 20, h - 20)
      c.font = font + "px Georgia,serif"
      c.textAlign = "center"
      c.textBaseline = "middle"
      c.fillText(text, w / 2, h * 0.53, w - 60)
    }),
  )
}
export function mural(evening = false) {
  return mat(
    0xffffff,
    satin,
    paint(1024, 1024, (c, w, h) => {
      const random = randomSequence(evening ? 667 : 777)
      const gradient = c.createLinearGradient(0, 0, 0, h)
      gradient.addColorStop(0, "#0b172d")
      gradient.addColorStop(0.64, evening ? "#ac5460" : "#2e7789")
      gradient.addColorStop(0.95, "#dfa45c")
      c.fillStyle = gradient
      c.fillRect(0, 0, w, h)
      c.fillStyle = "#ffe092"
      c.strokeStyle = "#ddac62"
      for (let i = 0; i < 156; i++) star(c, random() * w, random() * h, random() * 8)
      c.save()
      c.translate(512, 470)
      for (let i = 0; i < 100; i++) {
        c.rotate(tau / 100)
        c.lineWidth = i % 5 ? 1 : 4
        c.beginPath()
        c.moveTo(0, 135)
        c.lineTo(0, i % 5 ? 270 : 430)
        c.stroke()
      }
      c.beginPath()
      c.arc(0, 0, 125, 0, tau)
      c.fill()
      circle(c, 0, 0, 294)
      if (evening) {
        c.fillStyle = "#432644"
        c.beginPath()
        c.arc(47, -18, 113, 0, tau)
        c.fill()
      }
      c.restore()
      for (let j = 0; j < 3; j++) {
        c.fillStyle = ["#255672", "#142642", "#071729"][j]
        for (let i = 0; i < 28; i++) {
          const x = random() * w,
            top = 550 + random() * 210 + j * 110
          c.fillRect(x, top, 100, 500)
          c.fillRect(x + 20, top - 26, 60, 30)
          if (i % 2 === 0) c.fillRect(x + 47, top - 86, 6, 70)
          for (let k = 0; k < 5; k++) {
            c.fillStyle = "#e8b176"
            c.fillRect(x + 12 + k * 18, top + 14, 3, random() * 180 + 12)
            c.fillStyle = ["#255672", "#142642", "#071729"][j]
          }
        }
      }
      c.lineWidth = 8
      c.strokeRect(20, 20, 984, 984)
      grain(c, w, h, 15)
    }),
  )
}
