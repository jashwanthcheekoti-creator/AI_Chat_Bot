/**
 * GLSL Shaders for:
 * 1. The spherical cyan particle shell (with Fresnel rim brightening & fluid GPU wave displacement)
 * 2. Floating ambient dust particles distributed around the scene
 */

export const shellParticleVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uRadius;
  uniform vec3 uCursorDir;
  uniform float uCursorStrength;
  uniform vec3 uClickDir;
  uniform float uClickPulse;

  attribute vec3 aRandom;
  attribute float aSize;

  varying float vAlpha;
  varying float vHotness;
  varying float vViolet;

  // Smooth 3D harmonic wave displacement + tangential spherical glide
  vec3 computeFlowOffset(vec3 dir, float t, vec3 rnd) {
    float w1 = sin(dir.y * 3.8 + t * 0.95 + dir.x * 2.2);
    float w2 = cos(dir.z * 4.4 - t * 0.8 + dir.y * 2.7);
    float w3 = sin(dir.x * 5.2 + t * 1.1 - dir.z * 1.9);

    float radialPulse = (w1 * 0.5 + w2 * 0.35 + w3 * 0.15) * 0.055;
    float breathe = sin(t * 0.65 + rnd.x * 6.2831) * 0.018;

    // Smooth tangential flow along the sphere surface
    vec3 upAxis = abs(dir.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 tangent = normalize(cross(dir, upAxis));
    vec3 bitangent = normalize(cross(dir, tangent));

    float flowAngle = t * (0.18 + rnd.y * 0.14) + rnd.x * 6.2831;
    vec3 swirl = tangent * (sin(flowAngle) * 0.045 + w2 * 0.035)
               + bitangent * (cos(flowAngle) * 0.045 + w3 * 0.035);

    return dir * (radialPulse + breathe) + swirl;
  }

  void main() {
    vec3 dir = normalize(position);
    vec3 offset = computeFlowOffset(dir, uTime, aRandom);

    vec3 displaced = dir * (uRadius + aRandom.z * 0.09) + offset;

    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    vec3 viewDir = normalize(-mvPosition.xyz);
    vec3 viewNormal = normalize(normalMatrix * dir);

    // Selective Fresnel: sharper falloff so center stays dark and translucent
    float fresnel = pow(1.0 - abs(dot(viewNormal, viewDir)), 2.2);

    // Wave-gated rim accent so only selected energetic regions highlight in cyan
    float energyGate = 0.5 + 0.5 * sin(dir.x * 2.6 + dir.y * 3.1 - uTime * 0.55 + aRandom.x * 2.0);
    float shimmer = 0.65 + 0.35 * sin(uTime * (1.1 + aRandom.y * 1.4) + aRandom.x * 12.0);

    float cursorAlign = pow(max(dot(dir, normalize(uCursorDir)), 0.0), 2.5);
    float clickAlign = pow(max(dot(dir, normalize(uClickDir)), 0.0), 2.0);
    float interactBoost = cursorAlign * uCursorStrength * 0.25 + clickAlign * uClickPulse * 0.45;

    vAlpha = clamp((0.04 + fresnel * 0.30 * (0.45 + 0.55 * energyGate) + interactBoost * 0.22) * shimmer, 0.025, 0.44);
    vHotness = clamp(smoothstep(0.42, 0.96, fresnel * (0.4 + 0.6 * energyGate)) * shimmer + interactBoost * 0.45, 0.0, 1.0);
    vViolet = smoothstep(0.62, 0.98, aRandom.y) * (1.0 - vHotness * 0.6);

    float sizeScale = aSize * (0.72 + fresnel * 0.48);
    gl_PointSize = sizeScale * uPixelRatio * (7.5 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const shellParticleFragmentShader = /* glsl */ `
  uniform vec3 uColorBase;
  uniform vec3 uColorHot;

  varying float vAlpha;
  varying float vHotness;
  varying float vViolet;

  void main() {
    // Distance from center of the point sprite (0..0.5)
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    // Fine, crisp particle dot with subtle soft edge
    float core = smoothstep(0.46, 0.08, dist);
    float glow = exp(-dist * dist * 20.0);
    float intensity = mix(core, glow, 0.55);

    vec3 violetTint = vec3(0.46, 0.20, 0.88);
    vec3 baseBlue = mix(uColorBase, violetTint, vViolet * 0.42);
    vec3 color = mix(baseBlue, uColorHot, vHotness * 0.72);

    // Keep multiplier restrained to avoid additive white-out
    gl_FragColor = vec4(color * (0.68 + vHotness * 0.42), intensity * vAlpha);
  }
`;

export const ambientParticleVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;

  attribute vec3 aRandom;
  attribute float aSize;

  varying float vAlpha;
  varying float vTone;

  void main() {
    vec3 pos = position;

    // Slow organic 3D drift
    float speed = 0.15 + aRandom.x * 0.25;
    pos.x += sin(uTime * speed + aRandom.y * 6.2831) * 0.22;
    pos.y += cos(uTime * (speed * 0.8) + aRandom.z * 6.2831) * 0.25;
    pos.z += sin(uTime * (speed * 0.6) + aRandom.x * 6.2831) * 0.18;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float twinkle = 0.42 + 0.58 * sin(uTime * (1.0 + aRandom.y * 2.0) + aRandom.z * 10.0);

    vAlpha = twinkle * (0.24 + aRandom.z * 0.38);
    vTone = aRandom.x;
    gl_PointSize = aSize * uPixelRatio * (14.0 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const ambientParticleFragmentShader = /* glsl */ `
  uniform vec3 uColor;
  varying float vAlpha;
  varying float vTone;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float glow = exp(-dist * dist * 13.0);
    vec3 violetAccent = vec3(0.48, 0.20, 0.92);
    vec3 deepBlue = vec3(0.12, 0.38, 0.96);
    vec3 tint = mix(deepBlue, uColor, smoothstep(0.25, 0.75, vTone));
    tint = mix(tint, violetAccent, smoothstep(0.75, 1.0, vTone) * 0.65);

    gl_FragColor = vec4(tint * 1.15, glow * vAlpha);
  }
`;
