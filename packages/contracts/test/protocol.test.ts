import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'
import test from 'node:test'
import { WebSocketServer } from 'ws'
import { baselineSetup, KIT_IDS } from '../../physics/src/aeroPhysicsEngine.ts'
import { assertGeometryMatches, projectLoads } from '../src/adapter.ts'
import { defineCase, geometryConfiguration } from '../src/cfd.ts'
import type { CloudResult, CreateGeometry, CreateJob, GeometryInspection, Job, JobEvent, TunnelDomain, VerifiedGeometry } from '../src/cfd.ts'
import { CfdClient, CfdError, decodeEvent } from '../src/cfdClient.ts'

const sha = 'ab'.repeat(32)
const domain: TunnelDomain = { minM: [-15, 0, -10], maxM: [35, 10, 10], topAndSides: 'far-field',
  outletGaugePressurePa: 0, inletTurbulenceIntensity: 0.01, inletTurbulenceLengthM: 0.1 }
const inspection: GeometryInspection = { triangleCount: 12, boundsM: { min: [-1, 0, -1], max: [4, 1, 1] },
  openEdges: 0, nonManifoldEdges: 0, inconsistentWindingEdges: 0, inwardShells: 0, degenerateTriangles: 0,
  selfIntersections: 0, watertight: true, issues: [] }
const geometry = (hash: string): VerifiedGeometry => ({
  geometryId: 'g1', artifact: { id: 'a1', bytes: 32, sha256: hash, mediaType: 'model/gltf-binary' },
  report: structuredClone(inspection), patches: [{ name: 'body', part: 'bodyWheels' },
    { name: 'wheel-left', part: 'bodyWheels', wheel: { centerM: [0, 0.36, 0.8], axisUnit: [0, 0, 1], radiusM: 0.36 } },
    ...KIT_IDS.map(part => ({ name: part, part }))],
  configuration: geometryConfiguration(baselineSetup()),
})

test('case captures independent copies and makes drag follow signed yaw even at zero wind', () => {
  const s = baselineSetup()
  s.boundary.yawDeg = 15
  s.boundary.windKmh = 0
  const c = defineCase('g1', sha, s, domain)
  const load = projectLoads(c, [300, -1000, 50], [0, 0, -500])
  assert.equal(load.downforceN, 1000)
  assert.ok(Math.abs(load.dragN - (300 * Math.cos(Math.PI / 12) + 50 * Math.sin(Math.PI / 12))) < 1e-10)
  assert.equal(load.clDown, null)
  assert.equal(load.cd, null)
  s.vehicle.rideHeightMm = 22
  assert.equal(c.setup.vehicle.rideHeightMm, 40)
  assert.throws(() => defineCase('g1', 'bad hash', s, domain))
  assert.throws(() => defineCase('g1', sha, s, { ...domain, maxM: [-40, 0, 0] }))
})
test('dispatch guard detects changed wing geometry, broken shells and clipped tunnel bounds', () => {
  const c = defineCase('g1', sha, baselineSetup(), domain)
  const g = geometry(sha)
  assertGeometryMatches(c, g)
  g.configuration.shape.frontWing.angleDeg += 1
  assert.throws(() => assertGeometryMatches(c, g), /GEOMETRY_MISMATCH/)
  g.configuration = geometryConfiguration(c.setup)
  g.report.openEdges = 2
  assert.throws(() => assertGeometryMatches(c, g), /GEOMETRY_INVALID/)
  g.report.openEdges = 0
  g.report.boundsM.max = [50, 1, 1]
  assert.throws(() => assertGeometryMatches(c, g), /outside tunnel/)
})
test('replay filters duplicates and detects missing, unrelated and unrecognized events', () => {
  const frame = { jobId: 'j1', seq: 4, at: new Date(0).toISOString(), type: 'phase', phase: 'solving', progress: null }
  assert.equal(decodeEvent(JSON.stringify(frame), 'j1', 4), null)
  assert.deepEqual(decodeEvent(JSON.stringify(frame), 'j1', 3), frame)
  assert.throws(() => decodeEvent(JSON.stringify(frame), 'j1', 2), /gap/)
  assert.throws(() => decodeEvent(JSON.stringify(frame), 'j2', 3), /envelope/)
  assert.throws(() => decodeEvent(JSON.stringify({ ...frame, type: 'unknown' }), 'j1', 3), /envelope/)
})
test('HTTP upload, immutable job submit, WebSocket replay and result retrieval over loopback', { timeout: 8000 }, async t => {
  // The fixture exercises transport only. All solver metadata and binary bytes below are synthetic.
  const data = new Blob(['synthetic upload for a transport test'])
  const bytes = Buffer.from(await data.arrayBuffer())
  const digest = createHash('sha256').update(bytes).digest('hex')
  const g = geometry(digest)
  g.artifact.bytes = bytes.length
  const jobInput: CreateJob = { case: defineCase('g1', digest, baselineSetup(), domain), quality: 'standard',
    solver: { engine: 'openfoam', release: 'test', flow: 'incompressible-rans', turbulence: 'k-omega-sst',
      maxIterations: 500, residualTolerance: 1e-5, forceWindowIterations: 50, forceAbsoluteTolerance: 0.001 },
    requestedFields: [] }
  const now = new Date().toISOString()
  const queued: Job = { id: 'j1', phase: 'queued', solver: 'openfoam', progress: 0, latestSeq: 0, createdAt: now, updatedAt: now }
  const log: JobEvent[] = [
    { type: 'phase', jobId: 'j1', seq: 1, at: now, phase: 'solving', progress: null },
    { type: 'iteration', jobId: 'j1', seq: 2, at: now, sample: { iteration: 1,
      residuals: { momentumX: 0.04, momentumY: 0.02, momentumZ: 0.03, continuity: 0.01 },
      normalization: 'test fixture', clDown: 3, cd: 1 } },
    { type: 'result', jobId: 'j1', seq: 3, at: now, resultId: 'r1' },
    { type: 'phase', jobId: 'j1', seq: 4, at: now, phase: 'succeeded', progress: 1 },
  ]
  const mesh = { preset: 'standard' as const, cells: 8, surfaceFaces: 12, minVolumeM3: 1e-3, yPlusRange: null }
  const totals = projectLoads(jobInput.case, [100, -300, 0], [0, 0, -150])
  const result: CloudResult = { id: 'r1', jobId: 'j1', input: jobInput, reference: jobInput.case.reference, totals,
    provenance: { source: 'cloud-cfd', engine: 'openfoam', release: 'test', converged: false,
      termination: 'iteration-limit', finalIteration: 1, mesh }, parts: [{ part: 'bodyWheels', ...totals }],
    frontAxleN: 300 - 150 / 3.55, rearAxleN: 150 / 3.55, fields: [], warnings: ['synthetic transport fixture'] }
  let base = '', uploaded = false, jobBody: CreateJob | undefined, clientAuth: string | undefined
  let putAuth: string | undefined, putSucceeded = false
  const seenKeys: Array<string | string[] | undefined> = []
  const server = createServer(async (req, res) => {
    const path = new URL(req.url!, base).pathname
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(Buffer.from(chunk))
    const body = Buffer.concat(chunks)
    function json(status: number, value: unknown) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    if (path === '/v1/geometries') {
      clientAuth = req.headers.authorization
      seenKeys.push(req.headers['idempotency-key'])
      return json(201, { geometryId: 'g1', put: { url: base + '/store', headers: {}, expiresAt: now } })
    }
    if (path === '/store' && req.method === 'PUT') {
      putAuth = req.headers.authorization
      uploaded = body.equals(bytes)
      putSucceeded = true
      return json(uploaded ? 200 : 400, {})
    }
    if (path === '/v1/geometries/g1/complete') return json(202, { state: 'inspecting', geometryId: 'g1' })
    if (path === '/v1/geometries/g1') return json(200, { state: 'ready', ...g })
    if (path === '/v1/jobs') {
      seenKeys.push(req.headers['idempotency-key'])
      jobBody = JSON.parse(body.toString())
      return json(202, queued)
    }
    if (path === '/v1/jobs/j1/event-ticket') {
      const { afterSeq } = JSON.parse(body.toString())
      return json(200, { afterSeq, expiresAt: now, url: base.replace('http:', 'ws:') + '/stream?cursor=' + afterSeq })
    }
    if (path === '/v1/jobs/j1/events') {
      const query = new URL(req.url!, base).searchParams
      const after = Number(query.get('afterSeq')), limit = Number(query.get('limit'))
      const items = log.filter(e => e.seq > after).slice(0, limit)
      return json(200, { items, nextAfterSeq: items.at(-1)?.seq ?? after, hasMore: after + items.length < log.length })
    }
    if (path === '/v1/jobs/j1') return json(200, { ...queued, phase: 'succeeded', latestSeq: 4, resultId: 'r1' })
    if (path === '/v1/results/r1') return json(200, result)
    return json(404, { error: { code: 'NOT_FOUND', message: 'Unknown job', retryable: false } })
  })
  const ws = new WebSocketServer({ server, path: '/stream' })
  ws.on('connection', (socket, req) => {
    const after = Number(new URL(req.url!, base).searchParams.get('cursor'))
    for (const ev of log.filter(ev => ev.seq > after)) socket.send(JSON.stringify(ev))
    socket.close(1000)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  t.after(async () => {
    for (const peer of ws.clients) peer.terminate()
    await new Promise<void>(resolve => ws.close(() => resolve()))
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  })
  const client = new CfdClient({ baseUrl: base + '/v1/', bearerToken: async () => 'fixture-token' })
  const meta: CreateGeometry = { originalFormat: 'parametric', encoding: 'glb-triangles-m', fileName: 'fixture.glb',
    frame: 'front-axle-road/x-downstream/y-up/z-left', bytes: data.size, sha256: digest,
    configuration: g.configuration, patches: g.patches }
  assert.equal((await client.uploadGeometry(meta, data, 'upload-key')).state, 'inspecting')
  const ready = await client.geometry('g1')
  assert.equal(ready.state, 'ready')
  if (ready.state === 'ready') assertGeometryMatches(jobInput.case, ready)
  assert.ok(uploaded && putSucceeded)
  assert.equal(clientAuth, 'Bearer fixture-token')
  assert.equal(putAuth, undefined)
  assert.equal((await client.submit(jobInput, 'job-key')).id, 'j1')
  assert.deepEqual(jobBody, jobInput)
  assert.deepEqual(seenKeys, ['upload-key', 'job-key'])
  const page = await client.events('j1', 0, 1)
  assert.ok(page.hasMore)
  const received = [...page.items]
  const stream = await client.openEvents('j1', page.nextAfterSeq, ev => received.push(ev))
  await stream.closed
  assert.deepEqual(received, log)
  assert.equal(stream.cursor(), 4)
  assert.equal((await client.job('j1')).phase, 'succeeded')
  assert.deepEqual(await client.result('r1'), result)
  await assert.rejects(client.job('missing'), (e: unknown) => e instanceof CfdError && e.status === 404 && e.fault.code === 'NOT_FOUND')
})

test('browser fetch retains its global receiver when called by the client', async () => {
  const client = new CfdClient({
    baseUrl: 'https://fixture.invalid/api/v1',
    fetch: function (this: unknown) {
      assert.equal(this, globalThis)
      return Promise.resolve(Response.json({ id: 'fixture' }))
    },
  })
  assert.equal((await client.job('fixture')).id, 'fixture')
})
