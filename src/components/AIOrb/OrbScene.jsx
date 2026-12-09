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

    // 3. Click burst & expanding ripple state
    if (clickTriggerRef?.current) {
      clickTriggerRef.current = false
      ir.clickDir.copy(worldDir)
      ir.clickPulse = 1.0
      ir.clickProgress = 0.0
    }

    if (ir.clickPulse > 0.001) {
      ir.clickProgress = Math.min(ir.clickProgress + dt * 0.92, 1.0)
      ir.clickPulse *= Math.exp(-2.8 * dt)
    } else {
      ir.clickPulse = 0
    }

    // 4. Smoothly damped activity state (idle / thinking / responding)
    const stateKey = activityStateRef?.current ?? 'idle'
    const targets = ACTIVITY_TARGETS[stateKey] ?? ACTIVITY_TARGETS.idle
    const actDamp = 1 - Math.exp(-3.2 * dt)
    ir.activitySpeed += (targets.speed - ir.activitySpeed) * actDamp
    ir.activityIntensity += (targets.intensity - ir.activityIntensity) * actDamp
    ir.activityBreath += (targets.breath - ir.activityBreath) * actDamp

    const scaleBreath = 1.0 + Math.sin(t * 2.4) * ir.activityBreath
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
