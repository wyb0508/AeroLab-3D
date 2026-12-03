import { readFile } from 'node:fs/promises'
import { baselineSetup, installationDeltas, solveAero, stepHeave } from '../packages/physics/src/aeroPhysicsEngine.ts'
import type { HeaveState, TunnelSetup } from '../packages/physics/src/aeroPhysicsEngine.ts'

const args = process.argv.slice(2)
const configPath = args.find(arg => !arg.startsWith('--'))
const setup: TunnelSetup = configPath ? JSON.parse(await readFile(configPath, 'utf8')) : baselineSetup()

if (args.includes('--config')) {
  console.log(JSON.stringify(setup, null, 2))
} else if (args.includes('--json')) {
  console.log(JSON.stringify({ ...solveAero(setup), installationDeltas: installationDeltas(setup) }, null, 2))
} else if (args.includes('--bench')) {
  const times: number[] = []
  let checksum = 0
  for (let i = 0; i < 2400; i++) {
    const input = { ...setup, boundary: { ...setup.boundary, windKmh: 100 + i % 300 } }
    const start = performance.now()
    checksum += solveAero(input).downforceN + installationDeltas(input)[0]!.deltaDownforceN
    if (i >= 400) times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  console.log(JSON.stringify({ runtime: process.version, measuredCases: times.length,
    medianMs: times[Math.floor(times.length * 0.5)], p95Ms: times[Math.floor(times.length * 0.95)],
    checksum: Math.round(checksum) }, null, 2))
} else if (args.includes('--heave')) {
  const p = { effectiveMassKg: setup.vehicle.massKg * 0.85, stiffnessNPerM: 530000, dampingNsPerM: 7500, aeroLagS: 0.045 }
  let state: HeaveState = { heightMm: setup.vehicle.rideHeightMm, velocityMS: 0, delayedLoadN: 0 }
  console.log('timeS,heightMm,velocityMS,delayedLoadN')
  for (let i = 0; i <= 300; i++) {
    console.log([i / 100, state.heightMm.toFixed(4), state.velocityMS.toFixed(5), state.delayedLoadN.toFixed(2)].join(','))
    state = stepHeave(setup, state, 0.01, p)
  }
} else {
  const r = solveAero(setup)
  console.log(`AeroLab 3D · ${r.modelVersion} · 本地工程估算\n`)
  console.log(`风速 ${setup.boundary.windKmh} km/h，离地 ${setup.vehicle.rideHeightMm} mm，动压 ${r.air.dynamicPressurePa.toFixed(2)} Pa`)
  console.log(`下压力 ${r.downforceN.toFixed(1)} N（${r.downforceKgf.toFixed(1)} kgf），阻力 ${r.dragN.toFixed(1)} N`)
  console.log(`CL↓ ${r.clDown.toFixed(4)}，CD ${r.cd.toFixed(4)}，L/D ${r.liftDragRatio?.toFixed(2) ?? '—'}，前轴占比 ${r.frontPercent?.toFixed(2) ?? '—'} %`)
  console.log(`极速估算 ${r.topSpeed.rangeLimited ? '≥' : ''}${r.topSpeed.speedKmh.toFixed(1)} km/h，侧向极限估算 ${r.maxLateralG.toFixed(2)} g`)
  const deltas = installationDeltas(setup)
  console.table(r.parts.map(p => ({
    部件: p.id, 在车: p.installed, '表面下压力 N': +p.downforceN.toFixed(1), '表面阻力 N': +p.dragN.toFixed(1),
    '净下压力占比 %': p.sharePercent?.toFixed(1) ?? '—', '本件 L/D': p.efficiency?.toFixed(2) ?? '—',
    '整车装件差 ΔN': deltas.find(d => d.id === p.id)?.deltaDownforceN.toFixed(1) ?? '—',
  })))
  console.log('离地间隙扫描 · 其余条件固定')
  console.table([90, 65, 40, 32, 29, 24, 20, 16, 8].map(height => {
    const scan = solveAero({ ...setup, vehicle: { ...setup.vehicle, rideHeightMm: height } })
    return { '离地 mm': height, '车底平均 Cp': +scan.floor.meanCp.toFixed(3),
      '整车下压力 N': +scan.downforceN.toFixed(1), 车底状态: scan.floor.status }
  }))
}
