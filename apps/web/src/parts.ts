import type { PartId, VehicleModel } from './engine.ts'
export function modelName(model?: VehicleModel) {
  return model === 'bmw-m4-gt3' ? 'BMW M4 GT3' : 'AL-01'
}
export const names: Record<PartId, string> = {
  bodyWheels: '车身与车轮',
  frontWing: '前翼与端板',
  splitter: '前铲与导流板',
  sidepods: '侧箱与破风板',
  floor: '底盘与文丘里通道',
  diffuser: '尾部扩散器',
  rearWing: '尾翼与 DRS',
}
export const shortNames: Record<PartId, string> = {
  bodyWheels: '车身车轮',
  frontWing: '前翼',
  splitter: '前铲',
  sidepods: '侧箱',
  floor: '底板',
  diffuser: '扩散器',
  rearWing: '尾翼',
}
const gt3Names = { ...names, splitter: '前分流板', floor: '底板', rearWing: '尾翼' }
export function partNames(model?: VehicleModel) {
  return model === 'bmw-m4-gt3' ? gt3Names : names
}
