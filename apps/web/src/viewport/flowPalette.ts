// Viridis sampled at tenths of its domain. Knots are display-referred sRGB.
export const pressureStops = [
  '#440154',
  '#482475',
  '#414487',
  '#355f8d',
  '#2a788e',
  '#21918c',
  '#22a884',
  '#44bf70',
  '#7ad151',
  '#bddf26',
  '#fde725',
] as const
// At V∞ the ribbon is cyan. Accelerated flow turns violet and then magenta up to 1.5 V∞.
export const speedStops = [
  '#575080',
  '#616593',
  '#657caa',
  '#558b9e',
  '#4295a4',
  '#31a6b1',
  '#27bbc1',
  '#20ced4',
  '#21ddeb',
  '#bd79eb',
  '#e86ed9',
  '#f37ad7',
  '#ff89d5',
] as const

function gradient(stops: readonly string[]) {
  return 'linear-gradient(90deg, ' + stops.join(', ') + ')'
}
export const PRESSURE_GRADIENT = gradient(pressureStops)
export const FLOW_GRADIENT = gradient(speedStops)

// Interpolate the same sRGB knots as the legend, then convert to linear scene light.
export function paletteGLSL(name: string, stops: readonly string[]) {
  const colors = stops.map((hex) => {
    const rgb = [1, 3, 5].map((at) => (parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(6))
    return 'vec3(' + rgb.join(',') + ')'
  })
  const steps = colors.slice(0, -1).map((color, i) => {
    const upper = (i + 1).toFixed(1),
      lower = i.toFixed(1)
    const condition = i === 0 ? 'if' : 'else if'
    return `${condition} (x <= ${upper}) rgb = mix(${color}, ${colors[i + 1]}, x - ${lower});`
  })
  return [
    'vec3 ' + name + '(float t) {',
    '  float x = clamp(t,0.0,1.0)*' + (stops.length - 1).toFixed(1) + ';',
    '  vec3 rgb = ' + colors.at(-1) + ';',
    ...steps,
    '  return mix(rgb/12.92,pow((rgb+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),rgb));',
    '}',
  ].join('\n')
}
