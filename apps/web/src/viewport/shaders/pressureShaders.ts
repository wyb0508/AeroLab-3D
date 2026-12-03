import { paletteGLSL, pressureStops } from '../flowPalette'
import surfaceLighting from './pressureSurface.glsl?raw'
import vertex from './pressure.vert.glsl?raw'
import estimate from './pressure.frag.glsl?raw'

const surface = paletteGLSL('pressureRamp', pressureStops) + '\n' + surfaceLighting
export const estimateSurface = estimate.replace('/* PRESSURE_SURFACE */', surface)
export const solvedPressureVertex = vertex.replace(
  'void main() {',
  `
attribute float cellCp;
varying float vCp;
void main() {
  vCp = cellCp;`,
)
export const solvedPressureFragment = `
  varying float vCp;
  varying vec3 vPosition;
  varying vec3 vNormal;
  ${surface}
  void main() {
    gl_FragColor = vec4(pressureSurface(vCp, vPosition, vNormal, false),1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`
