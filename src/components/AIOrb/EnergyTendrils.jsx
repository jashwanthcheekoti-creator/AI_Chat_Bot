import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { createTendrilSystemGeometry } from './geometry/tendrilGeometry'
import {
  tendrilFragmentShader,
  tendrilParticleFragmentShader,
  tendrilParticleVertexShader,
  tendrilVertexShader,
} from './shaders/tendrilShader'

function createPassUniforms(widthScale, layerMode) {
  return {
    uTime: { value: 0 },
    uActivityIntensity: { value: 1.0 },
    uWidthScale: { value: widthScale },
    uLayerMode: { value: layerMode },
    uCursorDir: { value: new THREE.Vector3(0, 0, 1) },
    uCursorStrength: { value: 0 },
    uCursorActivity: { value: 0 },
    uClickDir: { value: new THREE.Vector3(0, 0, 1) },
    uClickPulse: { value: 0 },
    uClickProgress: { value: 0 },
    uBurstEnergy: { value: 0 },
    uBurstWave: { value: 0 },
    uTendrilExtension: { value: 1.0 },
    uColorRoyalBlue: { value: new THREE.Color('#1735d5') },
    uColorElectricBlue: { value: new THREE.Color('#246bff') },
    uColorCyan: { value: new THREE.Color('#35dfff') },
    uColorViolet: { value: new THREE.Color('#812eff') },
    uColorMagenta: { value: new THREE.Color('#d52bba') },
  }
}

/**
 * 3-pass layered plasma tendrils (Outer Aura -> Plasma Body -> Inner Filament)
 * sharing one GPU BufferGeometry with sparse stream sparks and cursor/click reactions.
 */
export function EnergyTendrils({ tendrilCount = 7, interactionRef }) {
  const auraMatRef = useRef(null)
  const bodyMatRef = useRef(null)
  const filamentMatRef = useRef(null)
  const particleMatRef = useRef(null)
  const { gl } = useThree()

  const { geometry, particleGeometry } = useMemo(
    () => createTendrilSystemGeometry({ primaryCount: tendrilCount }),
    [tendrilCount],
  )

  const auraUniforms = useMemo(() => createPassUniforms(3.2, 0.0), [])
  const bodyUniforms = useMemo(() => createPassUniforms(1.45, 1.0), [])
  const filamentUniforms = useMemo(() => createPassUniforms(0.52, 2.0), [])

  const particleUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uCursorDir: { value: new THREE.Vector3(0, 0, 1) },
      uCursorStrength: { value: 0 },
      uCursorActivity: { value: 0 },
      uClickDir: { value: new THREE.Vector3(0, 0, 1) },
      uClickPulse: { value: 0 },
      uClickProgress: { value: 0 },
      uBurstEnergy: { value: 0 },
      uBurstWave: { value: 0 },
      uTendrilExtension: { value: 1.0 },
      uColorCyan: { value: new THREE.Color('#35dfff') },
      uColorMagenta: { value: new THREE.Color('#d52bba') },
    }),
    [gl],
  )

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05)
    const ir = interactionRef?.current
    const speed = ir?.activitySpeed ?? 1.0
    const intensity = ir?.activityIntensity ?? 1.0

    const passRefs = [auraMatRef, bodyMatRef, filamentMatRef]
    for (let i = 0; i < passRefs.length; i++) {
      const mat = passRefs[i].current
      if (!mat) continue
      const u = mat.uniforms
      u.uTime.value += dt * speed
      u.uActivityIntensity.value = intensity
      if (ir) {
        u.uCursorDir.value.copy(ir.cursorDir)
        u.uCursorStrength.value = ir.cursorStrength
        u.uCursorActivity.value = ir.cursorActivity
        u.uClickDir.value.copy(ir.clickDir)
        u.uClickPulse.value = ir.clickPulse
        u.uClickProgress.value = ir.clickProgress
        u.uBurstEnergy.value = ir.burstEnergy
        u.uBurstWave.value = ir.burstWave
        u.uTendrilExtension.value = ir.tendrilExtension
      }
    }

    if (particleMatRef.current) {
      const pu = particleMatRef.current.uniforms
      pu.uTime.value += dt * speed
      pu.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
      if (ir) {
        pu.uCursorDir.value.copy(ir.cursorDir)
        pu.uCursorStrength.value = ir.cursorStrength
        pu.uCursorActivity.value = ir.cursorActivity
        pu.uClickDir.value.copy(ir.clickDir)
        pu.uClickPulse.value = ir.clickPulse
        pu.uClickProgress.value = ir.clickProgress
        pu.uBurstEnergy.value = ir.burstEnergy
        pu.uBurstWave.value = ir.burstWave
        pu.uTendrilExtension.value = ir.tendrilExtension
      }
    }
  })

  useEffect(() => {
    return () => {
      geometry.dispose()
      particleGeometry.dispose()
    }
  }, [geometry, particleGeometry])

  useEffect(() => {
    const auraMat = auraMatRef.current
    const bodyMat = bodyMatRef.current
    const filamentMat = filamentMatRef.current
    const pMat = particleMatRef.current
    return () => {
      auraMat?.dispose()
      bodyMat?.dispose()
      filamentMat?.dispose()
      pMat?.dispose()
    }
  }, [])

  return (
    <group>
      {/* Pass 1: Broad, soft royal-blue & violet outer aura */}
      <mesh geometry={geometry} frustumCulled={false}>
        <shaderMaterial
          ref={auraMatRef}
          vertexShader={tendrilVertexShader}
          fragmentShader={tendrilFragmentShader}
          uniforms={auraUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Pass 2: Electric-blue, violet & magenta plasma body */}
      <mesh geometry={geometry} frustumCulled={false}>
        <shaderMaterial
          ref={bodyMatRef}
          vertexShader={tendrilVertexShader}
          fragmentShader={tendrilFragmentShader}
          uniforms={bodyUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      {/* Pass 3: Narrow, bright cyan inner filament */}
      <mesh geometry={geometry} frustumCulled={false}>
        <shaderMaterial
          ref={filamentMatRef}
          vertexShader={tendrilVertexShader}
          fragmentShader={tendrilFragmentShader}
          uniforms={filamentUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <points geometry={particleGeometry} frustumCulled={false}>
        <shaderMaterial
          ref={particleMatRef}
          vertexShader={tendrilParticleVertexShader}
          fragmentShader={tendrilParticleFragmentShader}
          uniforms={particleUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  )
}
