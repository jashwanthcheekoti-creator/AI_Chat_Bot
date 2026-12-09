import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CoreSphere } from './CoreSphere'
import { ParticleShell } from './ParticleShell'
import { AmbientParticles } from './AmbientParticles'
import { EnergyRibbons } from './EnergyRibbons'
import { EnergyTendrils } from './EnergyTendrils'

const ACTIVITY_TARGETS = {
  idle: { speed: 1.0, intensity: 1.0, breath: 0.0 },
  thinking: { speed: 1.35, intensity: 1.15, breath: 0.015 },
  responding: { speed: 1.65, intensity: 1.3, breath: 0.038 },
}

/**
 * Coordinates all 3D layers of the AI Orb inside the R3F Canvas,
 * computing shared 3D pointer, click, and activity-state values once per frame.
 */
export function OrbScene({
  qualityConfig,
  isPointerActiveRef,
  clickTriggerRef,
  activityStateRef,
  isFullscreenRef,
}) {
  const groupRef = useRef(null)
  const cursorOffsetRef = useRef({ x: 0, y: 0 })

  // Shared 3D interaction state read by child layers without React re-renders
  const interactionRef = useRef({
    cursorDir: new THREE.Vector3(0, 0, 1),
    cursorStrength: 0,
    cursorActivity: 0,
    clickDir: new THREE.Vector3(0, 0, 1),
    clickPulse: 0,
    clickProgress: 0,
    burstTarget: 0,
    burstEnergy: 0,
    burstWave: 0,
    burstTimer: -1,
    burstStartExt: 1.0,
    tendrilExtension: 1.0,
    coreCompression: 0.0,
    activitySpeed: 1.0,
    activityIntensity: 1.0,
    activityBreath: 0.0,
    prevPointerX: 0,
    prevPointerY: 0,
    hasPrevPointer: false,
  })

  // Reusable math objects (zero per-frame allocations)
  const raycaster = useMemo(() => new THREE.Raycaster(), [])
  const virtualSphere = useMemo(
    () => new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1.52),
    [],
  )
  const hitPoint = useMemo(() => new THREE.Vector3(), [])
  const closestPoint = useMemo(() => new THREE.Vector3(), [])
  const worldDir = useMemo(() => new THREE.Vector3(0, 0, 1), [])
  const invQuat = useMemo(() => new THREE.Quaternion(), [])

  useFrame((state, delta) => {
    if (!groupRef.current) return
    const t = state.clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    const ir = interactionRef.current
    const isActive = isPointerActiveRef?.current ?? false

    // 1. Subtle cursor-reactive 3D group tilt combined with idle float/rotation
    const targetRotX = isActive ? -state.pointer.y * 0.19 : 0
    const targetRotY = isActive ? state.pointer.x * 0.22 : 0
    const tiltDamp = 1 - Math.exp(-5.0 * dt)
    cursorOffsetRef.current.x +=
      (targetRotX - cursorOffsetRef.current.x) * tiltDamp
    cursorOffsetRef.current.y +=
      (targetRotY - cursorOffsetRef.current.y) * tiltDamp

    groupRef.current.rotation.y = t * 0.08 + cursorOffsetRef.current.y
    groupRef.current.rotation.x =
      Math.sin(t * 0.35) * 0.04 + cursorOffsetRef.current.x
    groupRef.current.position.y = Math.sin(t * 0.6) * 0.05

    // 2. Analytical 3D ray-sphere intersection in group local space
    const needsRaycast = isActive || clickTriggerRef?.current
    let targetStrength = 0
    let pointerSpeed = 0

    if (needsRaycast) {
      raycaster.setFromCamera(state.pointer, state.camera)
      if (raycaster.ray.intersectSphere(virtualSphere, hitPoint)) {
        worldDir.copy(hitPoint).normalize()
      } else {
        raycaster.ray.closestPointToPoint(virtualSphere.center, closestPoint)
        worldDir.copy(closestPoint).normalize()
      }

      invQuat.copy(groupRef.current.quaternion).invert()
      worldDir.applyQuaternion(invQuat).normalize()
    }

    if (isActive) {
      ir.cursorDir.lerp(worldDir, 1 - Math.exp(-9.0 * dt)).normalize()

      if (ir.hasPrevPointer) {
        const dx = state.pointer.x - ir.prevPointerX
        const dy = state.pointer.y - ir.prevPointerY
        pointerSpeed = Math.min(Math.hypot(dx, dy) / Math.max(dt, 0.001), 4.0)
      }
      ir.prevPointerX = state.pointer.x
      ir.prevPointerY = state.pointer.y
      ir.hasPrevPointer = true

      targetStrength = pointerSpeed > 0.05 ? 1.0 : 0.38
    } else {
      ir.hasPrevPointer = false
    }

    ir.cursorStrength +=
      (targetStrength - ir.cursorStrength) * (1 - Math.exp(-4.5 * dt))
    const targetActivity = Math.min(pointerSpeed * 0.45, 1.0)
    const activityRate = targetActivity > ir.cursorActivity ? 9.5 : 2.2
    ir.cursorActivity +=
      (targetActivity - ir.cursorActivity) * (1 - Math.exp(-activityRate * dt))

    // 3. Click ripple & 3-phase fullscreen Implosion -> Compression -> Explosion state machine
    if (clickTriggerRef?.current) {
      clickTriggerRef.current = false
      ir.clickDir.copy(worldDir)
      ir.clickPulse = 1.0
      ir.clickProgress = 0.0

      if (isFullscreenRef?.current) {
        ir.burstTimer = 0.0
        ir.burstStartExt = ir.tendrilExtension
      }
    }

    if (ir.clickPulse > 0.001) {
      ir.clickProgress = Math.min(ir.clickProgress + dt * 0.92, 1.0)
      ir.clickPulse *= Math.exp(-2.8 * dt)
    } else {
      ir.clickPulse = 0
    }

    let burstScaleOffset = 0.0
    if (ir.burstTimer >= 0.0) {
      ir.burstTimer += dt
      const bt = ir.burstTimer

      if (bt < 0.34) {
        // PHASE 1: IMPLOSION (0.00s -> 0.34s) - rapid inward retraction
        const u = bt / 0.34
        const ease = u * u * (3.0 - 2.0 * u)
        ir.tendrilExtension = THREE.MathUtils.lerp(ir.burstStartExt, 0.06, ease)
        ir.coreCompression = ease * 0.55
        ir.burstEnergy = 0.0
        ir.burstWave = 1.0 - ease // Inward-traveling wave
        burstScaleOffset = -0.07 * ease
      } else if (bt < 0.58) {
        // PHASE 2: ENERGY COMPRESSION (0.34s -> 0.58s) - hold & concentrate core
        const u = (bt - 0.34) / 0.24
        const ease = Math.sin(u * Math.PI * 0.5)
        ir.tendrilExtension = 0.06
        ir.coreCompression = 0.55 + ease * 0.45
        ir.burstEnergy = 0.0
        ir.burstWave = 0.0
        burstScaleOffset = -0.07 - 0.03 * ease
      } else if (bt < 0.92) {
        // PHASE 3A: EXPLOSION RELEASE (0.58s -> 0.92s) - shoot outward beyond normal reach
        const u = (bt - 0.58) / 0.34
        const easeOut = 1.0 - Math.pow(1.0 - u, 3.0)
        ir.tendrilExtension = THREE.MathUtils.lerp(0.06, 1.34, easeOut)
        ir.coreCompression = (1.0 - easeOut) * 1.0
        ir.burstEnergy = easeOut
        ir.burstWave = easeOut * 0.72
        burstScaleOffset = THREE.MathUtils.lerp(-0.1, 0.06, easeOut)
      } else if (bt < 2.25) {
        // PHASE 3B: SETTLE (0.92s -> 2.25s) - gradually return to idle
        const u = (bt - 0.92) / 1.33
        const ease = 1.0 - Math.pow(1.0 - u, 2.2)
        ir.tendrilExtension = THREE.MathUtils.lerp(1.34, 1.0, ease)
        ir.coreCompression = 0.0
        ir.burstEnergy = 1.0 - ease
        ir.burstWave = 0.72 + ease * 0.55
        burstScaleOffset = THREE.MathUtils.lerp(0.06, 0.0, ease)
      } else {
        ir.burstTimer = -1.0
        ir.tendrilExtension = 1.0
        ir.coreCompression = 0.0
        ir.burstEnergy = 0.0
        ir.burstWave = 0.0
      }
    }

    // 4. Smoothly damped activity state + burst boost
    const stateKey = activityStateRef?.current ?? 'idle'
    const targets = ACTIVITY_TARGETS[stateKey] ?? ACTIVITY_TARGETS.idle
    const actDamp = 1 - Math.exp(-3.2 * dt)
    const targetSpeed = targets.speed + ir.burstEnergy * 1.55 + ir.coreCompression * 0.65
    const targetIntensity = targets.intensity + ir.burstEnergy * 0.38 + ir.coreCompression * 0.35
    const targetBreath = targets.breath + ir.burstEnergy * 0.045

    ir.activitySpeed += (targetSpeed - ir.activitySpeed) * actDamp
    ir.activityIntensity += (targetIntensity - ir.activityIntensity) * actDamp
    ir.activityBreath += (targetBreath - ir.activityBreath) * actDamp

    const scaleBreath = 1.0 + Math.sin(t * 2.4) * ir.activityBreath + burstScaleOffset
    groupRef.current.scale.setScalar(scaleBreath)
  })

  const tendrilCount =
    qualityConfig.coreSegments >= 64
      ? 7
      : qualityConfig.coreSegments >= 48
        ? 6
        : 5

  return (
    <>
      <AmbientParticles count={qualityConfig.ambientParticles} />
      <group ref={groupRef}>
        <CoreSphere
          radius={1.42}
          segments={qualityConfig.coreSegments}
          interactionRef={interactionRef}
        />
        <ParticleShell
          count={qualityConfig.shellParticles}
          radius={1.52}
          interactionRef={interactionRef}
        />
        <EnergyRibbons
          segmentsU={qualityConfig.ribbonSegmentsU}
          segmentsV={qualityConfig.ribbonSegmentsV}
          interactionRef={interactionRef}
        />
        <EnergyTendrils
          tendrilCount={tendrilCount}
          interactionRef={interactionRef}
        />
      </group>
    </>
  )
}
