import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  ambientParticleFragmentShader,
  ambientParticleVertexShader,
} from './shaders/particleShader'

function createAmbientGeometry(count) {
  const positions = new Float32Array(count * 3)
  const randoms = new Float32Array(count * 3)
  const sizes = new Float32Array(count)

  for (let i = 0; i < count; i++) {
    // Distribute in a wide volume around the orb, avoiding the inner core
    const radius = 1.9 + Math.random() * 3.4
    const theta = Math.random() * Math.PI * 2
    const phi = Math.acos(2 * Math.random() - 1)

    const i3 = i * 3
    positions[i3] = radius * Math.sin(phi) * Math.cos(theta)
    positions[i3 + 1] = radius * Math.sin(phi) * Math.sin(theta) * 0.78
    positions[i3 + 2] = radius * Math.cos(phi)

    randoms[i3] = Math.random()
    randoms[i3 + 1] = Math.random()
    randoms[i3 + 2] = Math.random()

    sizes[i] = 0.8 + Math.random() * 2.1
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('aRandom', new THREE.BufferAttribute(randoms, 3))
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1))
  return geometry
}

/**
 * Small floating cyan/blue particles drifting naturally around the scene.
 */
export function AmbientParticles({ count = 360 }) {
  const materialRef = useRef(null)
  const { gl } = useThree()

  const geometry = useMemo(() => createAmbientGeometry(count), [count])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uColor: { value: new THREE.Color('#42d8ff') },
    }),
    [gl],
  )

  useFrame((_, delta) => {
    if (materialRef.current) {
      materialRef.current.uniforms.uTime.value += delta
      materialRef.current.uniforms.uPixelRatio.value = Math.min(
        gl.getPixelRatio(),
        2,
      )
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
        vertexShader={ambientParticleVertexShader}
        fragmentShader={ambientParticleFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  )
}
