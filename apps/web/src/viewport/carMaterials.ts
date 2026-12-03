import * as T from 'three'

function dataMap(pixels: Uint8Array, size: number, repeatX: number, repeatY: number) {
  const tex = new T.DataTexture(pixels, size, size, T.RGBAFormat)
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.repeat.set(repeatX, repeatY)
  tex.magFilter = T.LinearFilter
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.anisotropy = 8
  tex.needsUpdate = true
  return tex
}

// Tileable 2-over/2-under twill. The same yarn crossings drive tangent-space slope and resin roughness.
function twillMaps() {
  const size = 128,
    normal = new Uint8Array(size * size * 4),
    albedo = new Uint8Array(size * size * 4),
    rough = new Uint8Array(size * size * 4)
  const height = (x: number, y: number) => {
    const u = (((x + size) % size) * 8) / size,
      v = (((y + size) % size) * 8) / size
    const across = (Math.floor(u) - Math.floor(v) + 8) % 4 < 2
    const lane = across ? v : u,
      along = across ? u : v
    const shoulder = Math.pow(Math.abs(Math.sin(Math.PI * lane)), 0.74)
    const fibres = 0.92 + 0.08 * Math.cos(2 * Math.PI * lane * 7)
    return shoulder * fibres * (0.76 + 0.24 * Math.sin(Math.PI * (along * 0.5 + lane * 0.5)))
  }
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const offset = 4 * (y * size + x)
      const dx = (height(x + 1, y) - height(x - 1, y)) * 0.82,
        dy = (height(x, y + 1) - height(x, y - 1)) * 0.82
      const len = Math.hypot(dx, dy, 1),
        r = Math.round(186 + 50 * (1 - height(x, y)))
      normal.set([(1 - dx / len) * 127.5, (1 - dy / len) * 127.5, (1 + 1 / len) * 127.5, 255], offset)
      rough.set([r, r, r, 255], offset)
      const yarn = Math.round(158 + 77 * height(x, y))
      albedo.set([yarn, yarn, yarn, 255], offset)
    }
  const map = dataMap(albedo, size, 29, 29)
  map.colorSpace = T.SRGBColorSpace
  return { map, normalMap: dataMap(normal, size, 29, 29), roughnessMap: dataMap(rough, size, 29, 29) }
}

// Circumferential heat cycles and rubber striations on a slick. Native lathe U follows rotation.
function treadMaps() {
  const size = 128,
    normal = new Uint8Array(size * size * 4),
    rough = new Uint8Array(size * size * 4)
  const tau = Math.PI * 2
  const grain = (u: number, v: number) =>
    0.5 +
    0.21 * Math.sin(tau * (11 * v + 0.39 * Math.sin(tau * (u + v)))) +
    0.15 * Math.sin(tau * (23 * v + 2 * u)) +
    0.09 * Math.cos(tau * (31 * v + 0.32 * Math.cos(tau * u)))
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size,
        v = y / size,
        g = grain(u, v),
        i = (y * size + x) * 4
      const r = Math.round(132 + 82 * g)
      rough.set([r, r, r, 255], i)
      const nx = grain(u - 0.007, v) - grain(u + 0.007, v),
        ny = grain(u, v - 0.007) - grain(u, v + 0.007)
      const n = Math.hypot(nx, ny, 1)
      normal.set([(1 + nx / n) * 127.5, (1 + ny / n) * 127.5, (1 + 1 / n) * 127.5, 255], i)
    }
  return { normalMap: dataMap(normal, size, 5, 1), roughnessMap: dataMap(rough, size, 5, 1) }
}
function coat(color: string) {
  return new T.MeshPhysicalMaterial({
    color,
    metalness: 0.6,
    roughness: 0.25,
    clearcoat: 1,
    clearcoatRoughness: 0.13,
  })
}
function metal(color: string, roughness: number, metalness: number) {
  return new T.MeshStandardMaterial({ color, roughness, metalness })
}
function printMaterial(draw: (ctx: CanvasRenderingContext2D) => void, w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  draw(ctx)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return new T.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    toneMapped: false,
  })
}
export function makeLivery() {
  const text = (word: string, color: string) =>
    printMaterial(
      (ctx) => {
        ctx.font = 'italic 900 103px Arial, sans-serif'
        ctx.fillStyle = color
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.translate(256, 69)
        ctx.scale(450 / ctx.measureText(word).width, 1)
        ctx.fillText(word, 0, 0)
      },
      512,
      128,
    )
  const weave = twillMaps(),
    grain = treadMaps()
  return {
    silver: coat('#a9b6bc'),
    ice: coat('#dce2dd'),
    lime: coat('#c6ef37'),
    dark: metal('#253139', 0.36, 0.53),
    carbon: new T.MeshPhysicalMaterial({
      color: '#343b40',
      metalness: 0.06,
      roughness: 0.84,
      specularIntensity: 0.58,
      ...weave,
      clearcoatNormalMap: weave.normalMap,
      clearcoatNormalScale: new T.Vector2(0.8, 0.8),
      normalScale: new T.Vector2(0.55, 0.55),
      clearcoat: 1,
      clearcoatRoughness: 0.1,
    }),
    black: metal('#0e151b', 0.72, 0.11),
    rubber: new T.MeshStandardMaterial({
      color: '#343536',
      roughness: 0.96,
      metalness: 0,
      ...grain,
      normalScale: new T.Vector2(0.52, 0.52),
    }),
    sidewall: new T.MeshPhysicalMaterial({
      color: '#2d3032',
      roughness: 0.53,
      metalness: 0,
      clearcoat: 0.15,
      clearcoatRoughness: 0.45,
    }),
    metal: metal('#b8c5c9', 0.25, 0.88),
    titanium: metal('#b79471', 0.34, 0.84),
    ceramic: metal('#545151', 0.54, 0.55),
    caliper: metal('#b86e2f', 0.3, 0.78),
    visor: new T.MeshPhysicalMaterial({
      color: '#203e50',
      roughness: 0.11,
      metalness: 0.81,
      clearcoat: 1,
      clearcoatRoughness: 0.07,
    }),
    rim: metal('#586268', 0.29, 0.84),
    ink: text('AEROLAB', '#1a2120'),
    number: text('01', '#18201a'),
    flank: printMaterial(
      (ctx) => {
        ctx.fillStyle = '#222a2c'
        ctx.beginPath()
        ctx.moveTo(0, 128)
        ctx.lineTo(312, 0)
        ctx.lineTo(438, 0)
        ctx.lineTo(125, 128)
        ctx.fill()
        ctx.fillStyle = '#c7ec38'
        ctx.beginPath()
        ctx.moveTo(148, 128)
        ctx.lineTo(453, 0)
        ctx.lineTo(512, 0)
        ctx.lineTo(225, 128)
        ctx.fill()
      },
      512,
      128,
    ),
    tireInk: printMaterial(
      (ctx) => {
        ctx.translate(256, 256)
        ctx.strokeStyle = '#b2b885'
        ctx.lineWidth = 2.5
        ctx.beginPath()
        ctx.arc(0, 0, 224, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = '#d7dbbd'
        ctx.font = 'bold 17px Arial'
        ctx.textAlign = 'center'
        for (const [word, offset] of [
          ['A E R O L A B', -Math.PI / 2],
          ['S L I C K   •   0 1', Math.PI / 2],
        ] as const) {
          Array.from(word).forEach((ch, i) => {
            const a = offset + (i - (word.length - 1) / 2) * 0.067
            ctx.save()
            ctx.rotate(a + Math.PI / 2)
            ctx.fillText(ch, 0, -198)
            ctx.restore()
          })
        }
      },
      512,
      512,
    ),
  }
}

export type Livery = ReturnType<typeof makeLivery>

export function disposeLivery(m: Livery) {
  const textures = new Set<T.Texture>()
  for (const material of Object.values(m)) {
    for (const value of Object.values(material)) if (value instanceof T.Texture) textures.add(value)
    material.dispose()
  }
  for (const texture of textures) texture.dispose()
}
