import { useEffect, useMemo, useRef } from 'react'
import { Canvas } from '@react-three/fiber'
import { EffectComposer, Bloom, Vignette } from '@react-three/postprocessing'
import { OrbScene } from './OrbScene'
import { QUALITY_PRESETS } from './qualityPresets'

/**
 * Reusable, GPU-accelerated 3D AI Assistant Orb component.
 *
 * Props:
 * - quality: 'low' | 'medium' | 'high' (default: 'high')
 * - activityState: 'idle' | 'thinking' | 'responding' (default: 'idle')
 * - particleCount: optional number to override the preset shell particle count
 * - onClick: optional click handler for container interactions (e.g. fullscreen toggle)
 * - className: optional Tailwind/CSS classes for sizing & positioning
 */
export function AIOrb({
  quality = 'high',
  activityState = 'idle',
  isFullscreen = false,
  disableBloom = false,
  particleCount,
  onClick,
  className = 'w-full h-full',
}) {
  const isPointerActiveRef = useRef(false)
  const clickTriggerRef = useRef(false)
  const activityStateRef = useRef(activityState)
  const isFullscreenRef = useRef(isFullscreen)

  useEffect(() => {
    activityStateRef.current = activityState
  }, [activityState])

  useEffect(() => {
    isFullscreenRef.current = isFullscreen
  }, [isFullscreen])

  const handlePointerEnter = (event) => {
    if (event.pointerType !== 'touch') {
      isPointerActiveRef.current = true
    }
  }

  const handlePointerLeave = () => {
    isPointerActiveRef.current = false
  }

  const handlePointerDown = () => {
    clickTriggerRef.current = true
  }

  const qualityConfig = useMemo(() => {
    const preset = QUALITY_PRESETS[quality] ?? QUALITY_PRESETS.high
    return {
      ...preset,
      shellParticles: particleCount ?? preset.shellParticles,
    }
  }, [quality, particleCount])

  return (
    <div
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onClick={onClick}
      className={`relative overflow-hidden select-none cursor-pointer ${className}`}
      style={{
        background:
          'radial-gradient(circle at 50% 50%, rgba(12, 30, 74, 0.50) 0%, rgba(5, 13, 34, 0.22) 45%, rgba(2, 6, 17, 0) 72%)',
      }}
    >
      <Canvas
        dpr={qualityConfig.dpr}
        camera={{ position: [0, 0, 5.65], fov: 46, near: 0.1, far: 50 }}
        gl={{
          antialias: true,
          alpha: true,
          powerPreference: 'high-performance',
        }}
      >
        <OrbScene
          qualityConfig={qualityConfig}
          isPointerActiveRef={isPointerActiveRef}
          clickTriggerRef={clickTriggerRef}
          activityStateRef={activityStateRef}
          isFullscreenRef={isFullscreenRef}
        />

        <EffectComposer multisampling={qualityConfig.multisampling}>
          {!disableBloom && (
            <Bloom
              intensity={0.6}
              luminanceThreshold={0.78}
              luminanceSmoothing={0.32}
              mipmapBlur={false}
            />
          )}
          <Vignette eskil={false} offset={0.22} darkness={0.58} />
        </EffectComposer>
      </Canvas>
    </div>
  )
}

export default AIOrb
