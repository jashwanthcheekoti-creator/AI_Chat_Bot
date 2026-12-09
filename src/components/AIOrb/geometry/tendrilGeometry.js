import * as THREE from 'three'

/**
 * Deterministic pseudo-random helper in [0, 1).
 */
export function seededRandom(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123
  return x - Math.floor(x)
}

/**
 * Builds a non-degenerate orthonormal basis (tangent, bitangent) around `dir`.
 */
export function buildOrthoBasis(dir) {
  const unit = dir.clone()
  if (unit.lengthSq() < 1e-8) {
    unit.set(0, 1, 0)
  } else {
    unit.normalize()
  }

  const refAxis =
    Math.abs(unit.y) > 0.88
      ? new THREE.Vector3(1, 0, 0)
      : new THREE.Vector3(0, 1, 0)

  const tangent = new THREE.Vector3().crossVectors(unit, refAxis)
  if (tangent.lengthSq() < 1e-8) {
    tangent.set(1, 0, 0)
  } else {
    tangent.normalize()
  }

  const bitangent = new THREE.Vector3().crossVectors(unit, tangent).normalize()
  return { normal: unit, tangent, bitangent }
}

const PRIMARY_PRESETS = [
  {
    theta: 0.05,
    phi: 0.12,
    bias: [0.92, 0.12, -0.12],
    len: 2.10,
    tone: 0.14,
    branches: [0.30, 0.56],
  },
  {
    theta: Math.PI - 0.08,
    phi: -0.10,
    bias: [-0.92, -0.12, 0.15],
    len: 2.15,
    tone: 0.22,
    branches: [0.28, 0.52],
  },
  {
    theta: Math.PI - 0.56,
    phi: 0.44,
    bias: [-0.76, 0.36, -0.20],
    len: 1.72,
    tone: 0.80,
    branches: [0.34],
  },
  {
    theta: -0.46,
    phi: -0.42,
    bias: [0.76, -0.34, 0.22],
    len: 1.76,
    tone: 0.82,
    branches: [0.42],
  },
  {
    theta: 0.68,
    phi: 0.46,
    bias: [0.64, 0.38, 0.26],
    len: 1.52,
    tone: 0.32,
    branches: [0.38],
  },
  {
    theta: Math.PI + 0.48,
    phi: -0.44,
    bias: [-0.76, -0.34, -0.18],
    len: 1.62,
    tone: 0.78,
    branches: [],
  },
  {
    theta: 1.95,
    phi: 0.48,
    bias: [-0.42, 0.40, 0.28],
    len: 1.38,
    tone: 0.42,
    branches: [],
  },
]

/**
 * Generates an asymmetric, organic S-curved primary plasma stream from the orb surface.
 */
function generatePrimaryStream(preset, index, sphereRadius) {
  const seed = index * 21.43 + 3.7
  const theta = preset.theta + (seededRandom(seed + 0.5) - 0.5) * 0.24
  const phi = preset.phi + (seededRandom(seed + 1.7) - 0.5) * 0.16

  const rootDir = new THREE.Vector3(
    Math.cos(phi) * Math.cos(theta),
    Math.sin(phi),
    Math.cos(phi) * Math.sin(theta),
  ).normalize()

  const { tangent, bitangent } = buildOrthoBasis(rootDir)
  const swirlSign = seededRandom(seed + 1.1) > 0.5 ? 1 : -1
  const angleOffset = seededRandom(seed + 2.3) * Math.PI * 2

  const sweepDir = tangent
    .clone()
    .multiplyScalar(Math.cos(angleOffset))
    .addScaledVector(bitangent, Math.sin(angleOffset))
    .normalize()
  const crossDir = new THREE.Vector3()
    .crossVectors(rootDir, sweepDir)
    .normalize()

  const biasDir = new THREE.Vector3(...preset.bias).normalize()
  const length = preset.len + (seededRandom(seed + 3.3) - 0.5) * 0.38
  const origin = rootDir.clone().multiplyScalar(sphereRadius)
  const controlPoints = [origin]

  const steps = 8
  const waveFreq = 1.65 + seededRandom(seed + 4.4) * 0.55
  const twistFreq = 2.25 + seededRandom(seed + 6.8) * 0.75

  for (let s = 1; s <= steps; s++) {
    const t = s / steps
    const radialDist = sphereRadius + length * Math.pow(t, 0.92)
    const sWave = Math.sin(t * Math.PI * waveFreq + seed * 0.6)
    const twistWave = Math.sin(t * Math.PI * twistFreq + seed * 1.3) * swirlSign
    const midWave = Math.sin(t * Math.PI * 3.6 + seed * 2.1) * 0.14

    const arcSweep = sWave * (0.44 + seededRandom(seed + s * 3.1) * 0.30) + midWave
    const sCurve = twistWave * (0.34 + seededRandom(seed + s * 5.7) * 0.24) - midWave * 0.75

    const pt = rootDir
      .clone()
      .multiplyScalar(radialDist)
      .addScaledVector(biasDir, t * length * 0.28)
      .addScaledVector(sweepDir, arcSweep * length * 0.42)
      .addScaledVector(crossDir, sCurve * length * 0.36)

    controlPoints.push(pt)
  }

  const curve = new THREE.CatmullRomCurve3(controlPoints, false, 'centripetal', 0.5)
  const points = curve.getPoints(50)

  return {
    curve,
    length,
    strand: {
      tier: 0,
      seed,
      rootDir,
      // ~18% narrower Tier 0 width with natural stream-to-stream variation
      baseWidth: 0.036 + seededRandom(seed + 5.9) * 0.018,
      taperPower: 0.9 + seededRandom(seed + 7.2) * 0.35,
      tone: preset.tone,
      points,
      spawnParticles: true,
    },
  }
}

/**
 * Generates an independently curved secondary branch or tertiary wisp emerging
 * smoothly from a parent curve, avoiding repetitive Y-shaped forks.
 */
function generateBranchStream(parentCurve, parentStrand, forkT, tier, seed) {
  const start = parentCurve.getPoint(forkT)
  const rawTangent = parentCurve.getTangent(forkT)
  const { normal: parentTangent, tangent: basisA, bitangent: basisB } =
    buildOrthoBasis(rawTangent)

  const outwardDir = start.clone().normalize()
  const rollAngle = seededRandom(seed + 3.7) * Math.PI * 2
  const sideDir = basisA
    .clone()
    .multiplyScalar(Math.cos(rollAngle))
    .addScaledVector(basisB, Math.sin(rollAngle))
    .normalize()

  const bendDir = new THREE.Vector3()
    .crossVectors(parentTangent, sideDir)
    .normalize()

  // Varied emergence angle & length per branch
  const tangentWeight = 0.52 + seededRandom(seed + 5.1) * 0.26
  const continueDir = parentTangent
    .clone()
    .multiplyScalar(tangentWeight)
    .addScaledVector(outwardDir, 1.0 - tangentWeight)
    .normalize()

  const branchLength =
    (tier === 1 ? 0.82 : 0.48) + seededRandom(seed + 9.3) * 0.42
  const divergeScale = 0.28 + seededRandom(seed + 11.9) * 0.32
  const curlSign = seededRandom(seed + 14.2) > 0.5 ? 1 : -1

  const p1 = start
    .clone()
    .addScaledVector(continueDir, branchLength * 0.26)
    .addScaledVector(sideDir, branchLength * 0.07 * divergeScale)

  const p2 = start
    .clone()
    .addScaledVector(continueDir, branchLength * 0.62)
    .addScaledVector(sideDir, branchLength * 0.36 * divergeScale)
    .addScaledVector(bendDir, branchLength * 0.16 * curlSign)

  const p3 = start
    .clone()
    .addScaledVector(continueDir, branchLength * 1.0)
    .addScaledVector(sideDir, branchLength * 0.55 * divergeScale)
    .addScaledVector(bendDir, -branchLength * 0.12 * curlSign)

  const curve = new THREE.CatmullRomCurve3(
    [start, p1, p2, p3],
    false,
    'centripetal',
    0.5,
  )
  const sampleCount = tier === 1 ? 30 : 20

  const baseWidth =
    tier === 1
      ? 0.028 + seededRandom(seed + 16.4) * 0.008
      : 0.014 + seededRandom(seed + 17.8) * 0.006

  const tone =
    seededRandom(seed + 2.2) > 0.4
      ? 1.0 - parentStrand.tone * 0.85
      : parentStrand.tone

  return {
    curve,
    strand: {
      tier,
      seed,
      rootDir: parentStrand.rootDir.clone(),
      baseWidth,
      taperPower: 1.0 + seededRandom(seed + 19.1) * 0.4,
      tone,
      points: curve.getPoints(sampleCount),
      spawnParticles: false,
    },
  }
}

/**
 * Generates an independent delicate tertiary wisp anchored near the outer sphere.
 */
function generateIndependentWisp(index, sphereRadius) {
  const seed = index * 53.17 + 109.4
  const theta = seededRandom(seed + 1.1) * Math.PI * 2
  const phi = (seededRandom(seed + 2.3) - 0.5) * 0.88

  const rootDir = new THREE.Vector3(
    Math.cos(phi) * Math.cos(theta),
    Math.sin(phi),
    Math.cos(phi) * Math.sin(theta),
  ).normalize()

  const { tangent, bitangent } = buildOrthoBasis(rootDir)
  const angle = seededRandom(seed + 4.5) * Math.PI * 2
  const sweepDir = tangent
    .clone()
    .multiplyScalar(Math.cos(angle))
    .addScaledVector(bitangent, Math.sin(angle))
    .normalize()

  const wispLen = 0.42 + seededRandom(seed + 6.7) * 0.56
  const origin = rootDir.clone().multiplyScalar(sphereRadius + 0.06)

  const p1 = origin
    .clone()
    .addScaledVector(rootDir, wispLen * 0.34)
    .addScaledVector(sweepDir, wispLen * 0.24)
  const p2 = origin
    .clone()
    .addScaledVector(rootDir, wispLen * 0.72)
    .addScaledVector(sweepDir, -wispLen * 0.14)
  const p3 = origin
    .clone()
    .addScaledVector(rootDir, wispLen)
    .addScaledVector(sweepDir, wispLen * 0.18)

  const curve = new THREE.CatmullRomCurve3(
    [origin, p1, p2, p3],
    false,
    'centripetal',
    0.5,
  )

  return {
    tier: 2,
    seed,
    rootDir,
    baseWidth: 0.014 + seededRandom(seed + 8.9) * 0.006,
    taperPower: 1.2 + seededRandom(seed + 10.3) * 0.35,
    tone: 0.35 + seededRandom(seed + 12.1) * 0.55,
    points: curve.getPoints(20),
    spawnParticles: false,
  }
}

/**
 * Packs all strand descriptors into one indexed BufferGeometry (with un-pre-tapered
 * baseWidth, taperPower, and tier attributes for GPU shaders) plus sparse particles.
 */
function packStrandsBufferGeometry(strands) {
  let totalVerts = 0
  let totalIndices = 0
  for (const s of strands) {
    totalVerts += s.points.length * 2
    totalIndices += (s.points.length - 1) * 6
  }

  const positions = new Float32Array(totalVerts * 3)
  const nextPositions = new Float32Array(totalVerts * 3)
  const rootDirs = new Float32Array(totalVerts * 3)
  const sides = new Float32Array(totalVerts)
  const progresses = new Float32Array(totalVerts)
  const seeds = new Float32Array(totalVerts)
  const widths = new Float32Array(totalVerts)
  const taperPowers = new Float32Array(totalVerts)
  const tiers = new Float32Array(totalVerts)
  const tones = new Float32Array(totalVerts)
  const indices = new Uint16Array(totalIndices)

  const particleCoords = []
  const particleRoots = []
  const particleProgs = []
  const particleSeeds = []
  const particleSizes = []
  const particleTones = []

  let vOffset = 0
  let iOffset = 0

  for (const stream of strands) {
    const count = stream.points.length
    for (let i = 0; i < count; i++) {
      const p = stream.points[i]
      const next =
        i < count - 1
          ? stream.points[i + 1]
          : new THREE.Vector3().subVectors(p, stream.points[i - 1]).add(p)
      const prog = i / (count - 1)

      for (let s = 0; s < 2; s++) {
        const vIdx = vOffset + i * 2 + s
        const v3 = vIdx * 3

        positions[v3] = p.x
        positions[v3 + 1] = p.y
        positions[v3 + 2] = p.z

        nextPositions[v3] = next.x
        nextPositions[v3 + 1] = next.y
        nextPositions[v3 + 2] = next.z

        rootDirs[v3] = stream.rootDir.x
        rootDirs[v3 + 1] = stream.rootDir.y
        rootDirs[v3 + 2] = stream.rootDir.z

        sides[vIdx] = s === 0 ? -1 : 1
        progresses[vIdx] = prog
        seeds[vIdx] = stream.seed
        widths[vIdx] = stream.baseWidth
        taperPowers[vIdx] = stream.taperPower
        tiers[vIdx] = stream.tier
        tones[vIdx] = stream.tone
      }

      if (stream.spawnParticles && i % 4 === 2) {
        const pSeed = stream.seed + i * 3.1
        particleCoords.push(
          p.x + (seededRandom(pSeed + 1.0) - 0.5) * 0.18,
          p.y + (seededRandom(pSeed + 2.0) - 0.5) * 0.18,
          p.z + (seededRandom(pSeed + 3.0) - 0.5) * 0.18,
        )
        particleRoots.push(stream.rootDir.x, stream.rootDir.y, stream.rootDir.z)
        particleProgs.push(prog)
        particleSeeds.push(pSeed)
        particleSizes.push(0.9 + seededRandom(pSeed + 4.0) * 1.45)
        particleTones.push(stream.tone)
      }

      if (i < count - 1) {
        const base = vOffset + i * 2
        indices[iOffset++] = base
        indices[iOffset++] = base + 1
        indices[iOffset++] = base + 2

        indices[iOffset++] = base + 1
        indices[iOffset++] = base + 3
        indices[iOffset++] = base + 2
      }
    }
    vOffset += count * 2
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aNextPos', new THREE.BufferAttribute(nextPositions, 3))
  geometry.setAttribute('aRootDir', new THREE.BufferAttribute(rootDirs, 3))
  geometry.setAttribute('aSide', new THREE.BufferAttribute(sides, 1))
  geometry.setAttribute('aProgress', new THREE.BufferAttribute(progresses, 1))
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
  geometry.setAttribute('aWidth', new THREE.BufferAttribute(widths, 1))
  geometry.setAttribute(
    'aTaperPower',
    new THREE.BufferAttribute(taperPowers, 1),
  )
  geometry.setAttribute('aTier', new THREE.BufferAttribute(tiers, 1))
  geometry.setAttribute('aTone', new THREE.BufferAttribute(tones, 1))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))

  const particleGeometry = new THREE.BufferGeometry()
  particleGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(new Float32Array(particleCoords), 3),
  )
  particleGeometry.setAttribute(
    'aRootDir',
    new THREE.BufferAttribute(new Float32Array(particleRoots), 3),
  )
  particleGeometry.setAttribute(
    'aProgress',
    new THREE.BufferAttribute(new Float32Array(particleProgs), 1),
  )
  particleGeometry.setAttribute(
    'aSeed',
    new THREE.BufferAttribute(new Float32Array(particleSeeds), 1),
  )
  particleGeometry.setAttribute(
    'aSize',
    new THREE.BufferAttribute(new Float32Array(particleSizes), 1),
  )
  particleGeometry.setAttribute(
    'aTone',
    new THREE.BufferAttribute(new Float32Array(particleTones), 1),
  )

  return { geometry, particleGeometry }
}

/**
 * Pure geometry generator for organic, asymmetric, branching 3D plasma tendrils.
 * Returns { geometry, particleGeometry, strands }.
 */
export function createTendrilSystemGeometry({
  primaryCount = 7,
  sphereRadius = 1.42,
} = {}) {
  const strands = []

  for (let i = 0; i < primaryCount; i++) {
    const preset = PRIMARY_PRESETS[i % PRIMARY_PRESETS.length]
    const { curve: primaryCurve, strand: primaryStrand } = generatePrimaryStream(
      preset,
      i,
      sphereRadius,
    )
    strands.push(primaryStrand)

    // Selective secondary branches with independently seeded forkT, angle & curvature
    const branchList = primaryCount >= 6 ? preset.branches : preset.branches.slice(0, 1)
    branchList.forEach((baseForkT, bIdx) => {
      const forkJitter = (seededRandom(primaryStrand.seed + 31.4 + bIdx * 11.7) - 0.5) * 0.08
      const forkT = Math.min(Math.max(baseForkT + forkJitter, 0.2), 0.66)
      const branchSeed = primaryStrand.seed + 47.3 + bIdx * 29.5
      const { curve: branchCurve, strand: branchStrand } = generateBranchStream(
        primaryCurve,
        primaryStrand,
        forkT,
        1,
        branchSeed,
      )
      strands.push(branchStrand)

      // Delicate tertiary wisp emerging from selected secondary branches
      if ((i + bIdx) % 2 === 0) {
        const wispSeed = branchSeed + 39.1
        const { strand: subWisp } = generateBranchStream(
          branchCurve,
          branchStrand,
          0.36 + seededRandom(wispSeed) * 0.22,
          2,
          wispSeed,
        )
        strands.push(subWisp)
      }
    })
  }

  // Independent hair-thin tertiary wisps around the orb
  const wispCount = primaryCount >= 7 ? 6 : primaryCount >= 6 ? 4 : 3
  for (let w = 0; w < wispCount; w++) {
    strands.push(generateIndependentWisp(w, sphereRadius))
  }

  const { geometry, particleGeometry } = packStrandsBufferGeometry(strands)
  return { geometry, particleGeometry, strands }
}
