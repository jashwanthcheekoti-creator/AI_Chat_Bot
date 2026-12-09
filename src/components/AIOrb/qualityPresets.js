/**
 * Quality presets controlling GPU workload (particle density, mesh resolution, DPR).
 */
export const QUALITY_PRESETS = {
  low: {
    shellParticles: 3500,
    ambientParticles: 40,
    coreSegments: 32,
    ribbonSegmentsU: 72,
    ribbonSegmentsV: 20,
    dpr: [1, 1.25],
    multisampling: 0,
  },
  medium: {
    shellParticles: 6500,
    ambientParticles: 70,
    coreSegments: 48,
    ribbonSegmentsU: 108,
    ribbonSegmentsV: 26,
    dpr: [1, 1.5],
    multisampling: 0,
  },
  high: {
    shellParticles: 10000,
    ambientParticles: 100,
    coreSegments: 64,
    ribbonSegmentsU: 136,
    ribbonSegmentsV: 32,
    dpr: [1, 1.5],
    multisampling: 2,
  },
}
