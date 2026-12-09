/**
 * GLSL Shaders for thin, luminous, intersecting plasma ribbons wrapping around
 * the spherical surface with cyan/electric-blue/violet gradients, traveling pulses,
 * and subtle cursor/click illumination.
 */

const ribbonDisplacementGLSL = /* glsl */ `
  vec3 computeRibbonPosition(vec2 uv, float time, float seed, float baseRadius, float flareStrength) {
    float u = uv.x;
    float v = uv.y;

    float freqScale = 1.0 + seed * 0.14;
    float angle = u * 6.2831853 + time * (0.16 + seed * 0.04) + seed * 2.1;

    // Sweeping organic path across and around the sphere
    float lat = sin(angle * 1.0 + seed * 2.3 + time * 0.24 * freqScale) * 0.85
              + cos(angle * 2.0 - time * 0.18 + seed * 1.4) * 0.30;

    float lengthTaper = sin(u * 3.14159265);
    float edgeMask = smoothstep(0.0, 1.0, v);

    float waveA = sin(u * 12.56637 * freqScale - time * 0.95 + seed * 4.2);
    float waveB = cos(u * 18.84955 + time * 0.72 * freqScale - v * 2.5 + seed * 1.9);
    float billow = waveA * 0.6 + waveB * 0.4;

    float radial = baseRadius
                 + edgeMask * lengthTaper * flareStrength * (0.3 + 0.7 * (0.5 + 0.5 * billow))
                 + sin(angle * 3.0 + time * 0.5 * freqScale) * 0.025;

    // Varying curvature and thin plasma-stream width
    float twist = sin(angle * 1.5 + time * 0.48 * freqScale + seed * 3.1) * 0.55;
    float widthSpan = (0.24 + 0.14 * sin(u * 6.2831853 + time * 0.55 + seed)) * (0.4 + 0.6 * lengthTaper);
    float widthOffset = (v - 0.5) * widthSpan;

    float theta = angle;
    float phi = lat + widthOffset * cos(twist);

    vec3 pos;
    pos.x = radial * cos(phi) * cos(theta);
    pos.y = radial * sin(phi) + widthOffset * sin(twist) * 0.45;
    pos.z = radial * cos(phi) * sin(theta);

    pos += normalize(pos) * (sin(u * 16.0 * freqScale + v * 5.0 - time * 1.3) * 0.014 * edgeMask);
    return pos;
  }
`;

export const ribbonMeshVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uRadius;
  uniform float uFlare;
  uniform vec3 uCursorDir;
  uniform float uCursorStrength;
  uniform vec3 uClickDir;
  uniform float uClickPulse;

  varying vec2 vUv;
  varying float vCrest;
  varying float vPulse;
  varying float vInteractGlow;

  ${ribbonDisplacementGLSL}

  void main() {
    vUv = uv;
    vec3 pos = computeRibbonPosition(uv, uTime, uSeed, uRadius, uFlare);
    vec3 dir = normalize(pos);

    float travel = sin(uv.x * 12.56637 - uTime * (1.15 + uSeed * 0.14) + uSeed * 3.7);
    vPulse = 0.5 + 0.5 * travel;
    vCrest = smoothstep(0.55, 0.98, uv.y) * (0.45 + 0.55 * vPulse);

    float cursorAlign = pow(max(dot(dir, normalize(uCursorDir)), 0.0), 2.5);
    float clickAlign = pow(max(dot(dir, normalize(uClickDir)), 0.0), 2.0);
    vInteractGlow = cursorAlign * uCursorStrength * 0.45 + clickAlign * uClickPulse * 0.85;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

export const ribbonMeshFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uActivityIntensity;
  uniform float uSeed;
  uniform vec3 uColorDeep;
  uniform vec3 uColorAccent;
  uniform vec3 uColorBright;

  varying vec2 vUv;
  varying float vCrest;
  varying float vPulse;
  varying float vInteractGlow;

  void main() {
    // Thin, glowing plasma stream profile
    float crossFade = smoothstep(0.0, 0.28, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
    float endFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
    float edgeFade = crossFade * endFade;

    float coreLine = exp(-pow((vUv.y - 0.60) * 6.0, 2.0)) * endFade;

    // Varying intensity & color transitions along each ribbon
    float accentWave = 0.5 + 0.5 * sin(vUv.x * 9.42 + uTime * 0.48 + uSeed * 2.5);
    float brightArc = smoothstep(0.25, 0.90, 0.5 + 0.5 * sin(vUv.x * 6.283 - uTime * 0.65 + uSeed * 3.1));

    vec3 basePlasma = mix(uColorDeep, uColorAccent, accentWave * 0.72);
    vec3 color = mix(basePlasma, uColorBright, clamp(coreLine * (0.65 + 0.35 * brightArc) + vCrest * 0.35 + vInteractGlow * 0.45, 0.0, 1.0));

    float alpha = (edgeFade * 0.11 + coreLine * (0.20 + 0.22 * brightArc)) * (0.68 + 0.32 * vPulse + vInteractGlow * 0.45) * mix(1.0, uActivityIntensity, 0.35);
    alpha = clamp(alpha, 0.0, 0.74);

    gl_FragColor = vec4(color * (0.82 + coreLine * 0.65 * brightArc + vInteractGlow * 0.5) * mix(1.0, uActivityIntensity, 0.65), alpha);
  }
`;

export const ribbonDotsVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uSeed;
  uniform float uRadius;
  uniform float uFlare;

  varying vec2 vUv;
  varying float vCrest;
  varying float vPulse;

  ${ribbonDisplacementGLSL}

  void main() {
    vUv = uv;
    vec3 pos = computeRibbonPosition(uv, uTime, uSeed, uRadius, uFlare);

    vPulse = 0.5 + 0.5 * sin(uv.x * 12.56637 - uTime * (1.15 + uSeed * 0.14) + uSeed * 3.7);
    vCrest = smoothstep(0.55, 0.98, uv.y) * (0.4 + 0.6 * vPulse);

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    float size = mix(0.65, 1.15, vCrest);
    gl_PointSize = size * uPixelRatio * (5.5 / -mvPosition.z);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const ribbonDotsFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform vec3 uColorDeep;
  uniform vec3 uColorAccent;
  uniform vec3 uColorBright;

  varying vec2 vUv;
  varying float vCrest;
  varying float vPulse;

  void main() {
    vec2 pt = gl_PointCoord - vec2(0.5);
    float dist = length(pt);
    if (dist > 0.5) discard;

    float dotGlow = exp(-dist * dist * 22.0);
    float crossFade = smoothstep(0.0, 0.24, vUv.y) * smoothstep(1.0, 0.85, vUv.y);
    float endFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);

    float accentWave = 0.5 + 0.5 * sin(vUv.x * 9.42 + uTime * 0.48 + uSeed * 2.5);
    vec3 basePlasma = mix(uColorDeep, uColorAccent, accentWave * 0.62);
    vec3 color = mix(basePlasma, uColorBright, vCrest * 0.78);

    float alpha = dotGlow * (0.05 + 0.17 * vCrest) * crossFade * endFade * (0.7 + 0.3 * vPulse);

    gl_FragColor = vec4(color * (0.72 + vCrest * 0.42), alpha);
  }
`;

export const membraneVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalDir;

  void main() {
    vec3 dir = normalize(position);
    vLocalDir = dir;

    // Subtle organic breathing & ripple on the spherical membrane
    float ripple = sin(dir.x * 3.2 + uTime * 0.65 + uSeed)
                 * cos(dir.y * 2.8 - uTime * 0.55)
                 * 0.022;
    vec3 displaced = position + dir * ripple;

    vNormal = normalize(normalMatrix * normalize(normal + dir * ripple));
    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    vViewPosition = -mvPosition.xyz;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const membraneFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform vec3 uColorBlue;
  uniform vec3 uColorCyan;
  uniform vec3 uColorViolet;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalDir;

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPosition);
    vec3 dir = normalize(vLocalDir);

    float ndotv = abs(dot(normal, viewDir));
    float fresnel = pow(1.0 - ndotv, 2.6);

    // Flowing, irregular caustic energy veins across the membrane
    float veinA = sin(dir.x * 4.5 + dir.y * 3.8 + uTime * 0.45 + uSeed * 2.1);
    float veinB = cos(dir.z * 5.2 - dir.y * 3.1 - uTime * 0.38 + uSeed * 4.3);
    float veinPattern = smoothstep(0.38, 0.94, 0.5 + 0.5 * (veinA * veinB));

    vec3 baseColor = mix(uColorBlue, uColorViolet, 0.5 + 0.5 * sin(dir.y * 2.5 + uSeed));
    vec3 color = mix(baseColor, uColorCyan, clamp(fresnel * 0.65 + veinPattern * 0.72, 0.0, 1.0));

    float alpha = (fresnel * 0.24 + veinPattern * 0.12) * (0.55 + 0.45 * fresnel);
    alpha = clamp(alpha, 0.0, 0.34);

    if (alpha < 0.003) discard;

    gl_FragColor = vec4(color * (0.85 + veinPattern * 0.45), alpha);
  }
`;
