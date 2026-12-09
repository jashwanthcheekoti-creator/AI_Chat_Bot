import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import {
  coreFragmentShader,
  coreInnerFragmentShader,
  coreVertexShader,
} from './shaders/coreShader'

/**
 * Multi-layered translucent 3D plasma energy core:
 * 1. Inner swirling royal-blue, violet, and magenta plasma volume.
 * 2. Outer translucent shell with delicate cyan rim, cursor distortion, and click ripple.
 */
export function CoreSphere({ radius = 1.42, segments = 64, interactionRef }) {
  const innerMatRef = useRef(null)
  const outerMatRef = useRef(null)

  const innerUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uActivityIntensity: { value: 1.0 },
      uCoreCompression: { value: 0.0 },
      uCursorDir: { value: new THREE.Vector3(0, 0, 1) },
      uCursorStrength: { value: 0 },
      uDeepNavy: { value: new THREE.Color('#03081a') },
      uRoyalBlue: { value: new THREE.Color('#134cf0') },
      uViolet: { value: new THREE.Color('#7c2ae8') },
      uMagenta: { value: new THREE.Color('#e02892') },
      uCyanHighlight: { value: new THREE.Color('#24e6ff') },
    }),
    [],
  )

  const outerUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uActivityIntensity: { value: 1.0 },
      uCursorDir: { value: new THREE.Vector3(0, 0, 1) },
      uCursorStrength: { value: 0 },
      uClickDir: { value: new THREE.Vector3(0, 0, 1) },
      uClickPulse: { value: 0 },
      uClickProgress: { value: 0 },
      uDeepNavy: { value: new THREE.Color('#040a1f') },
      uRoyalBlue: { value: new THREE.Color('#1658ff') },
      uViolet: { value: new THREE.Color('#7a29e8') },
      uMagenta: { value: new THREE.Color('#d9248a') },
      uCyanHighlight: { value: new THREE.Color('#28e8ff') },
    }),
    [],
  )

  useFrame((_, delta) => {
    const ir = interactionRef?.current
    const speed = ir?.activitySpeed ?? 1.0
    const intensity = ir?.activityIntensity ?? 1.0
    const compression = ir?.coreCompression ?? 0.0

    if (innerMatRef.current) {
      innerMatRef.current.uniforms.uTime.value += delta * speed
      innerMatRef.current.uniforms.uActivityIntensity.value = intensity
      innerMatRef.current.uniforms.uCoreCompression.value = compression
      if (ir) {
        innerMatRef.current.uniforms.uCursorDir.value.copy(ir.cursorDir)
        innerMatRef.current.uniforms.uCursorStrength.value = ir.cursorStrength
      }
    }

    if (outerMatRef.current) {
      outerMatRef.current.uniforms.uTime.value += delta * speed
      outerMatRef.current.uniforms.uActivityIntensity.value = intensity
      if (ir) {
        outerMatRef.current.uniforms.uCursorDir.value.copy(ir.cursorDir)
        outerMatRef.current.uniforms.uCursorStrength.value = ir.cursorStrength
        outerMatRef.current.uniforms.uClickDir.value.copy(ir.clickDir)
        outerMatRef.current.uniforms.uClickPulse.value = ir.clickPulse
        outerMatRef.current.uniforms.uClickProgress.value = ir.clickProgress
      }
    }
  })

  useEffect(() => {
    const innerMat = innerMatRef.current
    const outerMat = outerMatRef.current
    return () => {
      innerMat?.dispose()
      outerMat?.dispose()
    }
  }, [])

  return (
    <group>
      {/* Inner swirling violet/blue/magenta plasma depth layer */}
      <mesh>
        <sphereGeometry args={[radius * 0.84, segments, segments]} />
        <shaderMaterial
          ref={innerMatRef}
          vertexShader={coreVertexShader}
          fragmentShader={coreInnerFragmentShader}
          uniforms={innerUniforms}
          transparent
          depthWrite={false}
          side={THREE.FrontSide}
        />
      </mesh>

      {/* Outer translucent liquid-glass energy shell */}
      <mesh>
        <sphereGeometry args={[radius, segments, segments]} />
        <shaderMaterial
          ref={outerMatRef}
          vertexShader={coreVertexShader}
          fragmentShader={coreFragmentShader}
          uniforms={outerUniforms}
          transparent
          depthWrite={false}
          side={THREE.FrontSide}
        />
      </mesh>
    </group>
  )
}
