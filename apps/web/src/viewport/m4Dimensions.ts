/** Metres in the tunnel frame. The origin is on the road beneath the front axle. */
export const M4 = {
  length: 5.020,
  width: 2.040,
  height: 1.308,
  wheelbase: 2.917,
  frontTrack: 1.705,
  rearTrack: 1.698,
  frontRadius: 0.340,
  rearRadius: 0.355,
  frontTyreWidth: 0.300,
  rearTyreWidth: 0.310,
  rimDiameter: 18 * 0.0254,
  // The brochure's end dimensions do not sum to its overall length. Register the
  // axles first and fit these two aero extremities to the side silhouette.
  splitterTipX: -0.940,
  rearTipX: 4.080,
  referenceClearanceMm: 50,
} as const
