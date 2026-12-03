import * as T from 'three'

type Painter = (ctx: CanvasRenderingContext2D, w: number, h: number) => void

export function canvasTexture(width: number, height: number, draw: Painter, repeat = false) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!, width, height)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  if (repeat) map.wrapS = map.wrapT = T.RepeatWrapping
  return map
}

function coated(color: string, roughness: number, metalness: number, map?: T.Texture) {
  return new T.MeshStandardMaterial({ color, roughness, metalness, ...(map ? { map } : {}) })
}
function emitter(color: string, power: number) {
  return new T.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: power,
    roughness: 0.36,
    metalness: 0.1,
  })
}

function holes(honey: boolean) {
  const t = canvasTexture(
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = honey ? '#374048' : '#738089'
      ctx.fillRect(0, 0, w, h)
      const step = honey ? 32 : 16
      for (let row = -1; row <= h / step; row++)
        for (let col = -1; col <= w / step; col++) {
          const x = step * (col + (row & 1) * 0.5),
            y = step * row
          if (honey) {
            ctx.beginPath()
            for (let i = 0; i < 6; i++) {
              const a = (i * Math.PI) / 3
              const px = x + step * 0.51 * Math.sin(a),
                py = y + step * 0.61 * Math.cos(a)
              if (i === 0) ctx.moveTo(px, py)
              else ctx.lineTo(px, py)
            }
            ctx.closePath()
            const shade = ctx.createLinearGradient(x, y - 15, x + 6, y + 12)
            shade.addColorStop(0, '#0c1015')
            shade.addColorStop(0.8, '#141d24')
            shade.addColorStop(1, '#33404b')
            ctx.fillStyle = shade
            ctx.fill()
            ctx.lineWidth = 1.2
            ctx.strokeStyle = '#515f67'
            ctx.stroke()
          } else {
            ctx.fillStyle = '#8b989c'
            ctx.beginPath()
            ctx.arc(x, y + 1.2, 3.35, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = '#1a2228'
            ctx.beginPath()
            ctx.arc(x, y, 3.35, 0, Math.PI * 2)
            ctx.fill()
          }
        }
    },
    true,
  )
  t.repeat.set(honey ? 10 : 5, honey ? 5 : 2)
  return t
}

function floorTile() {
  return canvasTexture(
    256,
    256,
    (c, w, h) => {
      c.fillStyle = '#6d777a'
      c.fillRect(0, 0, w, h)
      // Deterministic aggregate in the anti-slip resin finish.
      let seed = 23891
      const rnd = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        return seed / 4294967296
      }
      for (let i = 0; i < 8200; i++) {
        c.fillStyle = rnd() > 0.48 ? 'rgba(24,33,39,.09)' : 'rgba(213,220,215,.08)'
        c.fillRect(rnd() * w, rnd() * h, 1 + rnd(), 1)
      }
      c.fillStyle = '#414b51'
      c.fillRect(0, 0, 2, h)
      c.fillRect(0, 0, w, 2)
      c.fillStyle = '#808886'
      c.fillRect(2, 2, 1, h - 2)
      c.fillRect(2, 2, w - 2, 1)
    },
    true,
  )
}

function cableGrate() {
  const texture = canvasTexture(
    256,
    64,
    (c, w, h) => {
      c.fillStyle = '#758086'
      c.fillRect(0, 0, w, h)
      for (let x = 3; x < 255; x += 12) {
        c.fillStyle = '#111b22'
        c.fillRect(x, 10, 5, 43)
        c.fillStyle = '#9aa4a7'
        c.fillRect(x + 5, 11, 1, 42)
      }
      for (const y of [5, 59]) {
        c.fillStyle = '#abb1b0'
        c.fillRect(0, y, w, 1)
        for (const x of [12, 92, 172, 244]) {
          c.fillStyle = '#384047'
          c.beginPath()
          c.arc(x, y, 2, 0, Math.PI * 2)
          c.fill()
        }
      }
    },
    true,
  )
  texture.repeat.set(12, 1)
  return texture
}

function brushedMap() {
  const texture = canvasTexture(
    128,
    128,
    (c, w, h) => {
      c.fillStyle = '#bec4c5'
      c.fillRect(0, 0, w, h)
      for (let y = 0; y < h; y++) {
        const k = Math.sin((y + 13) * 728.31) * 4603,
          v = 159 + Math.floor(35 * (k - Math.floor(k)))
        c.fillStyle = `rgb(${v},${v + 2},${v + 2})`
        c.fillRect(0, y, w, 1)
      }
    },
    true,
  )
  texture.repeat.set(1, 4)
  return texture
}

export function rulerMap(reverse: boolean) {
  return canvasTexture(2048, 96, (c, w, h) => {
    c.fillStyle = '#536067'
    c.fillRect(0, 0, w, h)
    const pixels = w / 11
    for (let i = 0; i <= 110; i++) {
      const x = (i * pixels) / 10,
        major = i % 10 === 0,
        middle = i % 5 === 0
      const tick = major ? 38 : middle ? 27 : 14
      c.fillStyle = major ? '#e3e8da' : '#aeb6ac'
      c.fillRect(x, reverse ? 0 : h - tick, major ? 3 : 2, tick)
      if (major && i < 110) {
        const meter = i / 10 - 2
        c.font = 'bold 29px monospace'
        c.fillText((meter > 0 ? '+' : '') + meter + ' m', x + 8, reverse ? 68 : 39)
      }
    }
  })
}

// Engineering reference drawings painted on the observation-room instruments.
function instrumentScreen(section: boolean) {
  const map = canvasTexture(512, 256, (c, w, h) => {
    c.fillStyle = '#102027'
    c.fillRect(0, 0, w, h)
    c.fillStyle = '#9cb9b6'
    c.font = '17px monospace'
    c.fillText(section ? 'TEST SECTION' : 'PRESSURE ARRAY', 17, 28)
    c.fillStyle = '#3f656c'
    c.fillRect(16, 39, w - 32, 1)
    c.strokeStyle = '#22404b'
    c.lineWidth = 1
    for (let x = 21; x < 500; x += 22) {
      c.beginPath()
      c.moveTo(x, 58)
      c.lineTo(x, 234)
      c.stroke()
    }
    for (let y = 58; y < 240; y += 22) {
      c.beginPath()
      c.moveTo(20, y)
      c.lineTo(492, y)
      c.stroke()
    }
    if (section) {
      c.strokeStyle = '#7d9f9a'
      c.lineWidth = 4
      c.beginPath()
      c.moveTo(28, 70)
      c.lineTo(77, 70)
      c.lineTo(133, 113)
      c.lineTo(380, 113)
      c.lineTo(434, 75)
      c.lineTo(480, 75)
      c.stroke()
      c.beginPath()
      c.moveTo(28, 205)
      c.lineTo(77, 205)
      c.lineTo(133, 166)
      c.lineTo(380, 166)
      c.lineTo(434, 198)
      c.lineTo(480, 198)
      c.stroke()
      c.strokeStyle = '#b99964'
      c.lineWidth = 2
      c.setLineDash([11, 7])
      c.beginPath()
      c.moveTo(20, 140)
      c.lineTo(494, 140)
      c.stroke()
    } else {
      for (let i = 0; i < 12; i++) {
        const x = 26 + (i % 6) * 80,
          y = 65 + Math.floor(i / 6) * 83
        c.strokeStyle = '#5e8385'
        c.lineWidth = 2
        c.strokeRect(x, y, 59, 54)
        c.fillStyle = '#9cafa3'
        c.fillRect(x + 7, y + 8, 21, 3)
        for (let j = 0; j < 5; j++) {
          c.fillStyle = j < 3 + (i % 3) ? '#89a98d' : '#394d53'
          c.fillRect(x + 7 + j * 9, y + 28, 6, 12)
        }
      }
    }
  })
  return new T.MeshBasicMaterial({ map, toneMapped: false })
}
export function makeFacilityMaterials() {
  const tile = floorTile()
  const brush = brushedMap()
  const hazard = canvasTexture(
    128,
    64,
    (c, w, h) => {
      c.fillStyle = '#222a2d'
      c.fillRect(0, 0, w, h)
      c.fillStyle = '#bd984c'
      for (let x = -64; x < w + 64; x += 64) {
        c.beginPath()
        c.moveTo(x, 0)
        c.lineTo(x + 23, 0)
        c.lineTo(x - 17, h)
        c.lineTo(x - 40, h)
        c.closePath()
        c.fill()
      }
    },
    true,
  )
  hazard.repeat.set(5, 1)
  const deck = coated('#a9b3b2', 0.82, 0.17, tile)
  tile.repeat.set(40, 32)
  const glass = new T.MeshPhysicalMaterial({
    color: '#6d8589',
    metalness: 0.05,
    roughness: 0.16,
    clearcoat: 0.32,
    clearcoatRoughness: 0.12,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: T.DoubleSide,
  })
  return {
    structure: coated('#4b5760', 0.55, 0.65),
    steel: coated('#8e999f', 0.41, 0.72),
    silver: coated('#cdd2d1', 0.31, 0.85, brush),
    shell: coated('#acb5b2', 0.45, 0.48),
    enamel: coated('#c1c6c0', 0.47, 0.3),
    plinth: coated('#313b44', 0.72, 0.33),
    black: coated('#172128', 0.62, 0.25),
    lining: coated('#4e5e66', 0.48, 0.67),
    copper: coated('#ac7650', 0.35, 0.8),
    titanium: coated('#7e878e', 0.32, 0.86),
    accent: coated('#c59e57', 0.54, 0.36),
    perforated: coated('#86949a', 0.69, 0.58, holes(false)),
    honey: coated('#c7d0cf', 0.69, 0.45, holes(true)),
    deck,
    hazard: coated('#ddd8c3', 0.7, 0.24, hazard),
    grate: coated('#adb8bb', 0.57, 0.65, cableGrate()),
    glass,
    screenSection: instrumentScreen(true),
    screenArray: instrumentScreen(false),
    windowRear: coated('#263036', 0.91, 0.08),
    instrument: coated('#53666d', 0.34, 0.48),
    light: emitter('#d6ebe8', 1.6),
    amber: emitter('#deaa64', 1.3),
    green: emitter('#99cb86', 1.4),
    nozzleStatus: emitter('#99cb86', 1.4),
    laser: emitter('#66d7bb', 1.8),
    rulerLeft: coated('#d2d9d5', 0.56, 0.48, rulerMap(false)),
    rulerRight: coated('#d2d9d5', 0.56, 0.48, rulerMap(true)),
  }
}
export type FacilityMaterials = ReturnType<typeof makeFacilityMaterials>
