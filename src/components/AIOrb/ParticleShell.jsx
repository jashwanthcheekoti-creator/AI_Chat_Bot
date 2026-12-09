import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  shellParticleFragmentShader,
  shellParticleVertexShader,
} from './shaders/particleShader'

/**
 * Generates evenly distributed points on a sphere using the Fibonacci lattice,
 * plus per-particle random attributes for GPU animation.
 */
function createShellGeometry(count) {
  const positions = new Float32Array(count * 3)
  const randoms = new Float32Array(count * 3)
  const sizes = new Float32Array(count)

  const goldenAngle = Math.PI * (3 - Math.sqrt(5))

  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2
    const radiusAtY = Math.sqrt(1 - y * y)
    const theta = goldenAngle * i

    const x = Math.cos(theta) * radiusAtY
    const z = Math.sin(theta) * radiusAtY

    const i3 = i * 3
    positions[i3] = x
    positions[i3 + 1] = y
    positions[i3 + 2] = z

    // Random values for phase, speed, and radial shell thickness
    randoms[i3] = Math.random()
    randoms[i3 + 1] = Math.random()
    randoms[i3 + 2] = (Math.random() - 0.5) * 2.0

    sizes[i] = 0.55 + Math.random() * 0.85
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  return geometry
}

/**
 * GPU-accelerated spherical shell of thousands of glowing cyan particles.
 */
export function ParticleShell({ count = 20000, radius = 1.52, interactionRef }) {
  const materialRef = useRef(null)
  const { gl } = useThree()

  const geometry = useMemo(() => createShellGeometry(count), [count])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uRadius: { value: radius },
      uCursorDir: { value: new THREE.Vector3(0, 0, 1) },
      uCursorStrength: { value: 0 },
      uClickDir: { value: new THREE.Vector3(0, 0, 1) },
      uClickPulse: { value: 0 },
      uColorBase: { value: new THREE.Color('#1456f0') },
      uColorHot: { value: new THREE.Color('#22dcff') },
    }),
    [gl, radius],
  )

  useFrame((_, delta) => {
    if (materialRef.current) {
      const u = materialRef.current.uniforms
      u.uTime.value += delta
      u.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2)
      const ir = interactionRef?.current
      if (ir) {
        u.uCursorDir.value.copy(ir.cursorDir)
        u.uCursorStrength.value = ir.cursorStrength
        u.uClickDir.value.copy(ir.clickDir)
        u.uClickPulse.value = ir.clickPulse
      }
    }
  })

  useEffect(() => {
    return () => {
      geometry.dispose()
    }
  }, [geometry])

  useEffect(() => {
    const mat = materialRef.current
    return () => {
      mat?.dispose()
    }
  }, [])

  return (
    <points geometry={geometry}>
      <shaderMaterial
        ref={materialRef}
        vertexShader={shellParticleVertexShader}
        fragmentShader={shellParticleFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  )
}
