/**
 * Final framebuffer comparison on a running Vite workbench. Example:
 * AEROLAB_PLAYWRIGHT=/path/to/playwright AEROLAB_CHROME=/path/to/chrome \
 *   node scripts/check-isometric-occlusion.mjs http://127.0.0.1:5173/ [OpenFOAM-job-id]
 * Omit the module/executable overrides when Playwright and its Chromium are installed locally.
 */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { chromium } = require(process.env.AEROLAB_PLAYWRIGHT || 'playwright')
const [base = 'http://127.0.0.1:5173/', jobId] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: process.env.AEROLAB_CHROME })

// The reference preserves ground, car, ribbons, lighting and post-processing. Camera-side enclosure
// assemblies are removed from the reference frame. Compare the final composed canvas,
// including the left edge of the engineering view where the contraction lip used to appear.
async function installProbe(page) {
  await page.evaluate(async () => {
    const modules = performance.getEntriesByType('resource').map((r) => r.name)
    const fiber = await import(modules.find((url) => url.includes('/@react-three_fiber.js')))
    const { store } = [...fiber._roots.values()].find(
      (root) => root.store.getState().gl.domElement === document.querySelector('.canvas-wrap canvas'),
    )
    const state = store.getState
    const image = document.createElement('canvas')
    const ctx = image.getContext('2d', { willReadFrequently: true })
    function capture() {
      const canvas = state().gl.domElement
      image.width = Math.min(520, canvas.width)
      image.height = Math.round((image.width * canvas.height) / canvas.width)
      ctx.drawImage(canvas, 0, 0, image.width, image.height)
      return ctx.getImageData(0, 0, image.width, image.height).data
    }
    function compare() {
      const { clock, frameloop, set } = state()
      const running = clock.running,
        autoStart = clock.autoStart
      const original = capture()
      const { camera, scene } = state()
      // In the front/left/top axonometric preset these are the upstream aperture, camera-side
      // cell wall, overhead rig, and corresponding outer shell. Hide only the mesh leaves;
      // the facility's frame callback legitimately updates visibility on the parent assemblies.
      const frontSections = new Set([0, 2, 4, 6, 8, 10])
      const panels = []
      scene.traverse((o) => {
        const sections = o.geometry?.getAttribute('cellSection')
        if (sections && frontSections.has(sections.getX(0))) panels.push(o)
      })
      if (!panels.length) throw Error('No foreground assemblies found in this test case')
      const visibility = panels.map((mesh) => mesh.visible)
      let reference
      try {
        // Keep one exact presented pose for both draws, including partially blended projections.
        set({ frameloop: 'never' })
        clock.running = false
        clock.autoStart = false
        panels.forEach((mesh) => {
          mesh.visible = false
        })
        state().advance(clock.elapsedTime, false)
        reference = capture()
      } finally {
        panels.forEach((mesh, i) => {
          mesh.visible = visibility[i]
        })
        state().advance(clock.elapsedTime, false)
        clock.running = running
        clock.autoStart = autoStart
        set({ frameloop })
        state().invalidate()
      }
      function percentChanged(left, right) {
        let changed = 0,
          count = 0
        for (let y = Math.floor(image.height * 0.12); y < image.height * 0.9; y++)
          for (let x = Math.floor(image.width * left); x < image.width * right; x++) {
            const offset = (y * image.width + x) * 4
            const maxDelta = Math.max(
              ...[0, 1, 2].map((c) => Math.abs(original[offset + c] - reference[offset + c])),
            )
            if (maxDelta > 18) changed++
            count++
          }
        return Number(((100 * changed) / count).toFixed(3))
      }
      return { left: percentChanged(0.01, 0.25), centre: percentChanged(0.25, 0.85), camera: camera.type }
    }
    window.readIso = (kind) =>
      new Promise((resolve, reject) => {
        let settledFrames = 0
        const stop = fiber.addAfterEffect(() => {
          const k = state().camera.projectionMatrix.elements[15]
          if (kind === 'moving' ? k < 0.72 || k >= 1 : state().camera.type !== 'OrthographicCamera') return
          // React commits the native camera to the effect composer after the handover frame.
          if (kind === 'settled' && ++settledFrames < 5) {
            state().invalidate()
            return
          }
          stop()
          clearTimeout(timeout)
          try {
            resolve(compare())
          } catch (error) {
            reject(error)
          }
        })
        const timeout = setTimeout(() => {
          stop()
          reject(Error('No ' + kind + ' isometric frame'))
        }, 10000)
        state().invalidate()
      })
  })
}

try {
  const obstructions = []
  const cases = [
    { name: 'desktop switch', width: 1440, height: 900, transition: true },
    { name: 'phone direct link', width: 390, height: 844 },
    ...(jobId ? [{ name: 'OpenFOAM direct link', width: 1280, height: 800, native: true }] : []),
  ]
  for (const test of cases) {
    const page = await browser.newPage({
      viewport: { width: test.width, height: test.height },
      reducedMotion: 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text())
    })
    const url = new URL(base)
    url.searchParams.set('camera', test.transition ? 'studio' : 'iso')
    if (test.native) {
      url.searchParams.set('foamJob', jobId)
      url.searchParams.set('field', '1')
    }
    url.hash = 'workbench'
    await page.goto(url.href, { waitUntil: 'networkidle' })
    await page.locator('.canvas-wrap canvas').waitFor()
    const model = page.getByLabel('赛车模型', { exact: true })
    if (!test.native && (await model.count()) && (await model.inputValue()) !== 'al01')
      await model.selectOption('al01')
    if (test.native) await page.getByLabel('OpenFOAM 壁面压力系数色标').waitFor()
    await installProbe(page)
    if (test.transition) {
      // Arm the sampler before issuing the real UI command, also on low frame-rate machines.
      await page.evaluate(() => {
        window.movingIso = window.readIso('moving')
      })
      await page.getByLabel('相机视角', { exact: true }).selectOption('iso')
    }
    for (const kind of test.transition ? ['moving', 'settled'] : ['settled']) {
      const result = await page.evaluate(
        (k) => (k === 'moving' ? window.movingIso : window.readIso('settled')),
        kind,
      )
      console.log(test.name, kind, result)
      if (result.left >= 1 || result.centre >= 1) obstructions.push({ name: test.name, kind, ...result })
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  assert.deepEqual(obstructions, [], 'Foreground enclosure appeared in the composed isometric view')
} finally {
  await browser.close()
}
