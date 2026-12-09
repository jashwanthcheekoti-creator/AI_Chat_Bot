import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import {
  membraneFragmentShader,
  membraneVertexShader,
  ribbonDotsFragmentShader,
  ribbonDotsVertexShader,
  ribbonMeshFragmentShader,
  ribbonMeshVertexShader,
} from './shaders/ribbonShader'

const RIBBON_CONFIGS = [
  {
    seed: 0.4,
    radius: 1.44,
    flare: 0.10,
    rotation: [0.32, 0.18, 0.25],
    deepColor: '#1456f0',
    accentColor: '#702bde',
    brightColor: '#12d9f5',
  },
  {
    seed: 1.5,
    radius: 1.46,
    flare: 0.13,
    rotation: [-0.48, 1.25, -0.30],
    deepColor: '#1456f0',
    accentColor: '#c43ceb',
    brightColor: '#12d9f5',
  },
  {
    seed: 2.7,
    radius: 1.48,
    flare: 0.09,
    rotation: [0.65, -1.55, 0.42],
    deepColor: '#0e3bd6',
    accentColor: '#702bde',
    brightColor: '#12d9f5',
  },
  {
    seed: 3.9,
    radius: 1.45,
    flare: 0.12,
    rotation: [1.05, 0.65, -0.58],
    deepColor: '#1456f0',
    accentColor: '#702bde',
    brightColor: '#12d9f5',
  },
]

function EnergyRibbonLayer({ config, segmentsU, segmentsV, interactionRef }) {
  const meshMatRef = useRef(null)
  const dotsMatRef = useRef(null)
  const { gl } = useThree()

  const geometry = useMemo(() => {
    return new THREE.PlaneGeometry(1, 1, segmentsU, segmentsV)
  }, [segmentsU, segmentsV])

  const meshUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uActivityIntensity: { value: 1.0 },
      uSeed: { value: config.seed },
      uRadius: { value: config.radius },
      uFlare: { value: config.flare },
      uCursorDir: { value: new THREE.Vector3(0, 0, 1) },
      uCursorStrength: { value: 0 },
      uClickDir: { value: new THREE.Vector3(0, 0, 1) },
      uClickPulse: { value: 0 },
      uColorDeep: { value: new THREE.Color(config.deepColor) },
      uColorAccent: { value: new THREE.Color(config.accentColor) },
      uColorBright: { value: new THREE.Color(config.brightColor) },
    }),
    [
      config.accentColor,
      config.brightColor,
      config.deepColor,
      config.flare,
      config.radius,
      config.seed,
    ],
  )

  const dotsUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
      uSeed: { value: config.seed },
      uRadius: { value: config.radius },
      uFlare: { value: config.flare },
      uColorDeep: { value: new THREE.Color(config.deepColor) },
      uColorAccent: { value: new THREE.Color(config.accentColor) },
      uColorBright: { value: new THREE.Color(config.brightColor) },
    }),
    [
      config.accentColor,
      config.brightColor,
      config.deepColor,
      config.flare,
      config.radius,
      config.seed,
      gl,
    ],
  )

  useFrame((_, delta) => {
    const ir = interactionRef?.current
    const speed = ir?.activitySpeed ?? 1.0
    const intensity = ir?.activityIntensity ?? 1.0

    if (meshMatRef.current) {
      meshMatRef.current.uniforms.uTime.value += delta * speed
      meshMatRef.current.uniforms.uActivityIntensity.value = intensity
      if (ir) {
        meshMatRef.current.uniforms.uCursorDir.value.copy(ir.cursorDir)
        meshMatRef.current.uniforms.uCursorStrength.value = ir.cursorStrength
        meshMatRef.current.uniforms.uClickDir.value.copy(ir.clickDir)
        meshMatRef.current.uniforms.uClickPulse.value = ir.clickPulse
      }
    }
    if (dotsMatRef.current) {
      dotsMatRef.current.uniforms.uTime.value += delta * speed
      dotsMatRef.current.uniforms.uPixelRatio.value = Math.min(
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
    const meshMat = meshMatRef.current
    const dotsMat = dotsMatRef.current
    return () => {
      meshMat?.dispose()
      dotsMat?.dispose()
    }
  }, [])

  return (
    <group rotation={config.rotation}>
      <mesh geometry={geometry}>
        <shaderMaterial
          ref={meshMatRef}
          vertexShader={ribbonMeshVertexShader}
          fragmentShader={ribbonMeshFragmentShader}
          uniforms={meshUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
      <points geometry={geometry}>
        <shaderMaterial
          ref={dotsMatRef}
          vertexShader={ribbonDotsVertexShader}
          fragmentShader={ribbonDotsFragmentShader}
          uniforms={dotsUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  )
}

const MEMBRANE_CONFIGS = [
  {
    seed: 1.2,
    radius: 1.49,
    rotation: [0.35, 0.2, 0.25],
    speedY: 0.09,
    speedX: 0.04,
  },
  {
    seed: 3.8,
    radius: 1.54,
    rotation: [-0.45, -0.35, 0.55],
    speedY: -0.07,
    speedX: 0.05,
  },
]

function EnergyMembraneLayer({ config }) {
  const meshRef = useRef(null)
  const matRef = useRef(null)

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSeed: { value: config.seed },
      uColorBlue: { value: new THREE.Color('#1456f0') },
      uColorCyan: { value: new THREE.Color('#12d9f5') },
      uColorViolet: { value: new THREE.Color('#702bde') },
    }),
    [config.seed],
  )

  useFrame((_, delta) => {
    if (matRef.current) {
      matRef.current.uniforms.uTime.value += delta
    }
    if (meshRef.current) {
      meshRef.current.rotation.y += delta * config.speedY
      meshRef.current.rotation.x += delta * config.speedX
    }
  })

  useEffect(() => {
    const mat = matRef.current
    return () => {
      mat?.dispose()
    }
  }, [])

  return (
    <mesh ref={meshRef} rotation={config.rotation}>
      <sphereGeometry args={[config.radius, 48, 48]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={membraneVertexShader}
        fragmentShader={membraneFragmentShader}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.FrontSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  )
}

/**
 * Multiple intersecting, flowing plasma ribbons and delicate spherical membranes
 * wrapping around the central sphere.
 */
export function EnergyRibbons({
  segmentsU = 136,
  segmentsV = 32,
  interactionRef,
}) {
  return (
    <group>
      {MEMBRANE_CONFIGS.map((config) => (
        <EnergyMembraneLayer key={config.seed} config={config} />
      ))}
      {RIBBON_CONFIGS.map((config) => (
        <EnergyRibbonLayer
          key={config.seed}
          config={config}
          segmentsU={segmentsU}
          segmentsV={segmentsV}
          interactionRef={interactionRef}
        />
      ))}
    </group>
  )
}
