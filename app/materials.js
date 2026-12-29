// Textures are drawn locally. Cases share the same print and slats for every instance of a SKU.
import * as T from './lib/three.min.js'

function texture(width, height, draw) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const c = canvas.getContext('2d')
  draw(c, width, height)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

function rect(c, color, x, y, w, h) {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}
function noise(c, w, h, wood = false) {
  let seed = 849
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < (wood ? 3200 : 10200); i++) {
    rect(
      c,
      random() < 0.5 ? '#1b130a0a' : '#ffffff13',
      w * random(),
      h * random(),
      wood ? random() * 90 : 1.6,
      wood ? 1.3 : 1.6
    )
  }
}

function label(c, sku, x, y) {
  rect(c, '#0002', x + 2, y + 2, 178, 105)
  rect(c, '#fffdf9', x, y, 178, 105)
  rect(c, '#15212a', x + 8, y + 8, 161, 22)
  c.fillStyle = '#fff'
  c.font = 'bold 15px sans-serif'
  c.fillText('BAYFRAME   /   LOAD', x + 14, y + 24)
  c.font = 'bold 22px monospace'
  c.fillStyle = '#17202b'
  c.fillText(sku, x + 10, y + 56, 153)
  for (let dx = 10; dx < 164;) {
    const stripe = dx % 7 === 0 ? 6 : (dx % 4) + 1
    rect(c, '#17202b', x + dx, y + 63, stripe, 31)
    dx += stripe + (dx % 3) + 1
  }
}

export function cargoSkin(item, face) {
  return texture(512, 512, (c, w, h) => {
    rect(c, item.color, 0, 0, w, h)
    const glaze = c.createLinearGradient(0, 0, 37, h)
    glaze.addColorStop(0, '#ffffff3a')
    glaze.addColorStop(0.32, '#ffffff0b')
    glaze.addColorStop(0.83, '#1d1a220b')
    glaze.addColorStop(1, '#1d1a2230')
    rect(c, glaze, 0, 0, w, h)
    noise(c, w, h)
    if (face === 'top') {
      rect(c, '#ffffff33', 0, 230, w, 52)
      rect(c, '#584b4145', 0, 253, w, 5)
      rect(c, '#fff4', 0, 259, w, 2)
      label(c, item.sku, 167, 74)
      c.font = 'bold 46px sans-serif'
      c.fillStyle = '#171c3075'
      c.fillText('↑↑', 226, 417)
    } else {
      rect(c, '#ffffff2a', 235, 0, 42, 55)
      rect(c, '#33293c1c', 0, 461, w, 2)
      if (face === 'front') {
        label(c, item.sku, 167, 222)
        c.fillStyle = '#151e30c0'
        c.font = 'bold 38px monospace'
        c.fillText('↑↑', 167, 131)
        c.font = 'bold 22px sans-serif'
        c.fillText('BAYFRAME', 168, 410)
      } else {
        label(c, item.sku, 42, 84)
        c.fillStyle = '#182636cb'
        c.font = 'bold 39px monospace'
        c.fillText('↑↑', 375, 125)
        c.font = 'bold 27px monospace'
        c.fillText(item.sku, 46, 407, 350)
      }
    }
    // Strapping wraps round the top and down the long faces.
    if (face !== 'end')
      for (const x of [79, 426]) {
        rect(c, '#1915183b', x - 2, 0, 18, 512)
        rect(c, '#28303b', x, 0, 11, 512)
        rect(c, '#4e5563', x, 0, 3, 512)
        rect(c, '#181925', x + 9, 0, 2, 512)
        if (face === 'front') {
          rect(c, '#d3d8d7', x - 1, 356, 14, 16)
          rect(c, '#757e83', x - 1, 358, 14, 6)
        }
      }
    for (const x of [0, 501]) rect(c, '#45241213', x, 0, 11, h)
    for (const y of [0, 501]) rect(c, '#45241219', 0, y, w, 11)
  })
}

export function decking() {
  return texture(1024, 512, (c, w, h) => {
    rect(c, '#b5a490', 0, 0, w, h)
    noise(c, w, h, true)
    for (let y = 0; y <= 512; y += 64) {
      rect(c, '#5444336b', 0, y, w, 2)
      rect(c, '#fff6', 0, y + 2, w, 1)
      for (let x = 4; x < w; x += 126) {
        rect(c, '#53433173', x, y + 5, 3, 3)
        rect(c, '#53433173', x, y + 57, 3, 3)
      }
    }
    for (let i = 0; i < 4; i++) {
      const gradient = c.createLinearGradient(0, 0, 0, 98)
      gradient.addColorStop(0, '#31272bbe')
      gradient.addColorStop(1, '#31272b00')
      rect(c, gradient, 0, 0, i % 2 ? h : w, 100)
      c.translate(i % 2 ? h : w, 0)
      c.rotate(Math.PI / 2)
    }
  })
}

export function caution() {
  return texture(256, 64, (c, w, h) => {
    rect(c, '#f9a11f', 0, 0, w, h)
    c.transform(1, 0, -0.48, 1, 0, 0)
    for (let x = 0; x < w + 64; x += 60) rect(c, '#1f252b', x, 0, 30, h)
  })
}

export function stencil(code) {
  return texture(768, 64, (c, w, h) => {
    rect(c, '#ef550e', 0, 0, w, h)
    c.fillStyle = '#fffef6'
    c.font = 'bold 48px monospace'
    c.fillText('B A Y F R A M E    /    ' + code, 16, 49, 730)
  })
}

export function shadow() {
  return texture(768, 384, (c, w, h) => {
    c.filter = 'blur(22px)'
    rect(c, '#25323b72', 60, 64, w - 120, h - 128)
    c.filter = 'blur(9px)'
    rect(c, '#15233155', 78, 76, w - 156, h - 152)
  })
}
