/**
 * GLSL Shaders for the 2-layer 3D plasma energy core:
 * - Inner layer: swirling deep royal-blue, violet, and magenta plasma currents.
 * - Outer layer: translucent liquid-glass shell with delicate cyan-blue rim,
 *   localized cursor distortion, and an expanding circular click ripple.
 */

const noiseFunctionsGLSL = /* glsl */ `
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }

  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);

    return mix(
      mix(
        mix(hash(i + vec3(0, 0, 0)), hash(i + vec3(1, 0, 0)), f.x),
        mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x),
        f.y
      ),
      mix(
        mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x),
        mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 3; i++) {
      v += a * noise(p);
      p = p * 2.07 + vec3(0.17, -0.11, 0.23);
      a *= 0.5;
    }
    return v;
  }
`;

export const coreVertexShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCursorDir;
  uniform float uCursorStrength;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalPos;
  varying vec3 vDir;

  ${noiseFunctionsGLSL}

  void main() {
    vec3 dir = normalize(position);
    vDir = dir;

    // Subtle organic surface distortion + localized cursor pull
    float n1 = fbm(dir * 2.0 + vec3(uTime * 0.14, -uTime * 0.11, uTime * 0.09));
    float n2 = noise(dir * 3.5 - vec3(uTime * 0.18, uTime * 0.13, -uTime * 0.16));
    float cursorAlign = pow(max(dot(dir, normalize(uCursorDir)), 0.0), 3.0);
    float cursorPull = cursorAlign * uCursorStrength * 0.045 * sin(uTime * 3.2 + dir.y * 4.0);

    float displacement = ((n1 - 0.5) * 0.042) + ((n2 - 0.5) * 0.018) + cursorPull;

    vec3 displacedPos = position + dir * displacement;
    vLocalPos = displacedPos;
    vNormal = normalize(normalMatrix * normalize(normal + dir * displacement * 1.4));

    vec4 mvPosition = modelViewMatrix * vec4(displacedPos, 1.0);
    vViewPosition = -mvPosition.xyz;

    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const coreInnerFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uActivityIntensity;
  uniform float uCoreCompression;
  uniform vec3 uDeepNavy;
  uniform vec3 uRoyalBlue;
  uniform vec3 uViolet;
  uniform vec3 uMagenta;
  uniform vec3 uCyanHighlight;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalPos;

  ${noiseFunctionsGLSL}

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPosition);
    float ndotv = max(dot(normal, viewDir), 0.0);

    // Rich internal domain-warped plasma clouds
    vec3 p = vLocalPos * 1.55;
    vec3 warp = vec3(
      fbm(p + vec3(uTime * 0.11, -uTime * 0.08, uTime * 0.07)),
      fbm(p + vec3(-uTime * 0.09, uTime * 0.12, -uTime * 0.06) + vec3(3.1)),
      fbm(p + vec3(uTime * 0.07, uTime * 0.08, -uTime * 0.10) + vec3(6.4))
    );

    float plasma = fbm(p * 1.5 + warp * 1.6 + vec3(0.0, -uTime * 0.09, 0.0));
    float violetField = fbm(p * 2.1 - warp * 1.3 + vec3(uTime * 0.06, 0.0, uTime * 0.07));

    vec3 color = mix(uDeepNavy, uRoyalBlue, smoothstep(0.22, 0.68, plasma) * 0.9);
    color = mix(color, uViolet, smoothstep(0.32, 0.74, violetField) * 0.85);

    float magentaHighlight = smoothstep(0.48, 0.88, violetField * plasma * 1.75);
    color = mix(color, uMagenta, magentaHighlight * 0.58);

    float cyanPocket = smoothstep(0.58, 0.94, plasma);
    color += uCyanHighlight * cyanPocket * 0.38;

    // Concentrated cyan-purple core glow during Phase 2 compression (kept below Bloom flicker)
    vec3 compressionGlow = mix(uViolet, uCyanHighlight, 0.55) * uCoreCompression * (0.35 + 0.35 * ndotv);
    color += compressionGlow;

    // Smooth, restrained rhythmic pulse when thinking/responding
    float activityPulse = 1.0 + (uActivityIntensity - 1.0) * (0.72 + 0.16 * sin(uTime * 1.6));

    // Fade softly toward the edges of the inner volume
    float softEdge = smoothstep(0.0, 0.55, ndotv);
    float alpha = clamp((0.28 + plasma * 0.32 + uCoreCompression * 0.22) * (0.45 + 0.55 * softEdge) * mix(1.0, uActivityIntensity, 0.45), 0.18, 0.80);

    gl_FragColor = vec4(color * activityPulse, alpha);
  }
`;

export const coreFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uActivityIntensity;
  uniform vec3 uCursorDir;
  uniform float uCursorStrength;
  uniform vec3 uClickDir;
  uniform float uClickPulse;
  uniform float uClickProgress;

  uniform vec3 uDeepNavy;
  uniform vec3 uRoyalBlue;
  uniform vec3 uViolet;
  uniform vec3 uMagenta;
  uniform vec3 uCyanHighlight;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vLocalPos;
  varying vec3 vDir;

  ${noiseFunctionsGLSL}

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 viewDir = normalize(vViewPosition);
    vec3 dir = normalize(vDir);

    float ndotv = max(dot(normal, viewDir), 0.0);
    float fresnel = pow(1.0 - ndotv, 2.7);
    float crispRim = pow(1.0 - ndotv, 4.6);

    // Outer translucent energy currents moving across the shell
    vec3 p = vLocalPos * 1.3;
    vec3 warp = vec3(
      fbm(p + vec3(-uTime * 0.07, uTime * 0.06, uTime * 0.05)),
      fbm(p + vec3(uTime * 0.06, -uTime * 0.08, uTime * 0.04) + vec3(4.2)),
      fbm(p + vec3(-uTime * 0.05, uTime * 0.05, uTime * 0.07) + vec3(8.1))
    );

    float current = fbm(p * 1.45 + warp * 1.35);
    float violetVeil = fbm(p * 1.9 - warp * 1.1);

    vec3 color = mix(uDeepNavy, uRoyalBlue, smoothstep(0.32, 0.78, current) * 0.65);
    color = mix(color, uViolet, smoothstep(0.45, 0.82, violetVeil) * 0.55);
    color = mix(color, uMagenta, smoothstep(0.66, 0.90, violetVeil * current * 1.8) * 0.35);

    // Bright icy-blue/cyan illuminated regions + delicate outer rim
    float icyRegion = smoothstep(0.62, 0.90, current) * (0.25 + 0.75 * fresnel);
    color += uCyanHighlight * icyRegion * 0.52;
    color += mix(uRoyalBlue, uCyanHighlight, 0.82) * fresnel * 0.75;
    color += uCyanHighlight * crispRim * 0.68;

    // Localized cursor illumination
    float cursorAlign = pow(max(dot(dir, normalize(uCursorDir)), 0.0), 3.0);
    color += uCyanHighlight * cursorAlign * uCursorStrength * 0.32;

    // Expanding circular click ripple across the spherical surface
    float clickAngle = acos(clamp(dot(dir, normalize(uClickDir)), -1.0, 1.0));
    float rippleRadius = uClickProgress * 3.14159;
    float ringDist = abs(clickAngle - rippleRadius);
    float clickRing = exp(-ringDist * ringDist * 28.0) * uClickPulse;
    color += mix(uViolet, uCyanHighlight, 0.78) * clickRing * 1.25;

    // Keep center translucent so the inner plasma volume shows through with 3D depth
    float alpha = clamp(0.08 + current * 0.13 + fresnel * 0.56 + clickRing * 0.35, 0.06, 0.84);

    gl_FragColor = vec4(color * mix(1.0, uActivityIntensity, 0.55), alpha);
  }
`;
