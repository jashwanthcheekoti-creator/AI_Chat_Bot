/**
 * GLSL Shaders for autonomous, branching 3D plasma tendrils and sparse sparks.
 * - Continuous autonomous GPU undulation & traveling pulses even when idle.
 * - Localized cursor bending/ripples + outward click energy wave.
 */

const tendrilMotionGLSL = /* glsl */ `
  // Multi-frequency organic plasma flow with 3D helical twist & lateral undulation
  vec3 computePlasmaFlow(vec3 rootDir, float prog, float seed, float time, float activity, float burstEnergy) {
    // Roots stay anchored to orb surface; outer sections flow smoothly
    float envelope = smoothstep(0.0, 0.68, prog);

    vec3 rDir = normalize(rootDir);
    vec3 refAxis = abs(rDir.y) > 0.88 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 axisA = normalize(cross(rDir, refAxis));
    vec3 axisB = normalize(cross(rDir, axisA));

    // Seed-varied incommensurate speeds & spatial frequencies (no synchronized oscillation)
    float s1 = fract(seed * 0.731);
    float s2 = fract(seed * 1.419);
    float speed = 0.58 + s1 * 0.34 + activity * 0.52 + burstEnergy * 0.65;

    float waveAmp = 1.0 + burstEnergy * 0.85;
    float wave1 = sin(prog * (3.2 + s1 * 1.1) - time * speed + seed * 6.2831);
    float wave2 = cos(prog * (5.7 + s2 * 1.5) - time * (speed * 0.73) + seed * 4.1);
    float wave3 = sin(prog * (8.9 + s1 * 1.9) + time * (speed * 0.51) + seed * 2.7);

    float latA = (wave1 * 0.11 + wave2 * 0.048 + wave3 * 0.018) * waveAmp;
    float latB = (cos(prog * (3.6 + s2 * 1.2) - time * (speed * 0.84) + seed * 5.3) * 0.11
               + sin(prog * (6.4 + s1 * 1.4) - time * (speed * 0.62) + seed * 1.9) * 0.045) * waveAmp;

    // Gentle 3D helical twist around the stream's axis (amplifies during burst)
    float twistAngle = sin(time * (0.32 + s2 * 0.22) + seed * 3.7) * prog * (0.65 + burstEnergy * 0.65);
    float ct = cos(twistAngle);
    float st = sin(twistAngle);
    vec3 twistedLateral = axisA * (latA * ct - latB * st)
                        + axisB * (latA * st + latB * ct);

    // Subtle longitudinal breathing + outward burst surge along the stream
    float surge = sin(prog * 2.6 - time * (speed * 0.9) + seed * 2.1) * 0.028
                + burstEnergy * 0.34 * smoothstep(0.0, 0.85, prog);

    return (twistedLateral + rDir * surge) * envelope;
  }

  vec3 applyInteractionField(
    vec3 p,
    float prog,
    vec3 rootDir,
    vec3 cursorDir,
    float cursorStrength,
    float cursorActivity,
    vec3 clickDir,
    float clickPulse,
    float clickProgress,
    float time,
    out float interactBoost
  ) {
    vec3 pDir = normalize(p);
    vec3 cDir = normalize(cursorDir);
    vec3 kDir = normalize(clickDir);

    // Localized cursor proximity
    float localAlign = max(dot(pDir, cDir), 0.0);
    float rootAlign = max(dot(normalize(rootDir), cDir), 0.0);
    float cursorMask = pow(mix(rootAlign, localAlign, 0.68), 2.4);

    float travelWave = sin(prog * 8.5 - time * 4.8) * 0.5 + 0.5;
    float cursorBoost = cursorMask * (cursorStrength * 0.55 + cursorActivity * 0.90 * travelWave);

    // Outward click wave surging along tendrils near the click point
    float clickAlign = pow(max(dot(normalize(rootDir), kDir), 0.0), 1.8);
    float waveDist = abs(prog - clickProgress);
    float clickWave = exp(-waveDist * waveDist * 26.0) * clickPulse * clickAlign;

    interactBoost = cursorBoost + clickWave * 1.35;

    // Smooth localized bend toward cursor
    vec3 target = cDir * length(p);
    float bend = cursorMask * cursorStrength * 0.22 * smoothstep(0.06, 0.92, prog);
    vec3 bent = mix(p, target, bend);

    vec3 perpAxis = normalize(cross(pDir, vec3(0.0, 1.0, 0.07)));
    vec3 ripple = perpAxis
                * (sin(prog * 7.5 - time * 4.4) * cursorMask * cursorActivity * 0.095
                   + clickWave * 0.075)
                * smoothstep(0.0, 0.55, prog);

    return bent + ripple;
  }
`;

export const tendrilVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uWidthScale;
  uniform vec3 uCursorDir;
  uniform float uCursorStrength;
  uniform float uCursorActivity;
  uniform vec3 uClickDir;
  uniform float uClickPulse;
  uniform float uClickProgress;
  uniform float uBurstEnergy;
  uniform float uBurstWave;
  uniform float uTendrilExtension;

  attribute vec3 aNextPos;
  attribute vec3 aRootDir;
  attribute float aSide;
  attribute float aProgress;
  attribute float aSeed;
  attribute float aWidth;
  attribute float aTaperPower;
  attribute float aTier;
  attribute float aTone;

  varying float vProgress;
  varying float vSide;
  varying float vSeed;
  varying float vTone;
  varying float vTier;
  varying float vInteractBoost;

  ${tendrilMotionGLSL}

  void main() {
    vProgress = aProgress;
    vSide = aSide;
    vSeed = aSeed;
    vTone = aTone;
    vTier = aTier;

    float tierScale = 1.0 - aTier * 0.12;
    float disturbance = 0.0;
    vec3 surfaceAnchor = normalize(aRootDir) * 1.38;
    vec3 flowedPos = position + computePlasmaFlow(aRootDir, aProgress, aSeed, uTime, uCursorActivity, uBurstEnergy) * tierScale;
    vec3 retractedPos = mix(surfaceAnchor, flowedPos, uTendrilExtension);
    vec3 pos = applyInteractionField(
      retractedPos,
      aProgress,
      aRootDir,
      uCursorDir,
      uCursorStrength,
      uCursorActivity,
      uClickDir,
      uClickPulse,
      uClickProgress,
      uTime,
      disturbance
    );

    float dummyBoost = 0.0;
    float nextProg = min(aProgress + 0.022, 1.0);
    vec3 flowedNext = aNextPos + computePlasmaFlow(aRootDir, nextProg, aSeed, uTime, uCursorActivity, uBurstEnergy) * tierScale;
    vec3 retractedNext = mix(surfaceAnchor, flowedNext, uTendrilExtension);
    vec3 nextPos = applyInteractionField(
      retractedNext,
      nextProg,
      aRootDir,
      uCursorDir,
      uCursorStrength,
      uCursorActivity,
      uClickDir,
      uClickPulse,
      uClickProgress,
      uTime,
      dummyBoost
    );

    // Traveling radial energy wave (inward during implosion, outward shockwave during explosion)
    float bw = (aProgress - uBurstWave) * 4.5;
    float waveActivity = max(uBurstEnergy, (1.0 - clamp(uTendrilExtension, 0.0, 1.0)) * 0.55);
    float burstWavePulse = exp(-(bw * bw)) * waveActivity;
    vInteractBoost = disturbance + burstWavePulse * 0.78 + uBurstEnergy * 0.22;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    vec4 mvNext = modelViewMatrix * vec4(nextPos, 1.0);

    // 3D view-space perpendicular filament extrusion
    vec3 viewTangent = mvNext.xyz - mvPos.xyz;
    float tLen = length(viewTangent);
    viewTangent = tLen > 0.0001 ? viewTangent / tLen : vec3(0.0, 1.0, 0.0);

    vec3 viewDir = normalize(-mvPos.xyz);
    vec3 sideVec = cross(viewTangent, viewDir);
    float sLen = length(sideVec);
    sideVec = sLen > 0.0001 ? sideVec / sLen : vec3(1.0, 0.0, 0.0);

    // Strand hierarchy width & tapering (Tier 0 primary, Tier 1 branch, Tier 2 wisp)
    float isPrimary = 1.0 - smoothstep(0.0, 0.5, aTier);
    float isWisp = smoothstep(1.2, 2.0, aTier);
    float tierWidthMult = mix(0.72, 1.15, isPrimary) * mix(1.0, 0.68, isWisp);
    float minTipRatio = mix(0.05, 0.08, isPrimary) * mix(1.0, 0.60, isWisp);

    // Subtle organic root flare on primary streams
    float rootFlare = 1.0 + isPrimary * (1.0 - smoothstep(0.0, 0.22, aProgress)) * 0.25;

    float taperCurve = pow(smoothstep(0.06, 1.0, aProgress), aTaperPower);
    float taper = mix(1.0, minTipRatio, taperCurve);
    float halfWidth = aWidth * uWidthScale * tierWidthMult * rootFlare * taper * (1.0 + disturbance * 0.24);

    mvPos.xyz += sideVec * (aSide * halfWidth);

    gl_Position = projectionMatrix * mvPos;
  }
`;

export const tendrilFragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uActivityIntensity;
  uniform float uLayerMode;
  uniform float uCursorActivity;
  uniform vec3 uColorRoyalBlue;
  uniform vec3 uColorElectricBlue;
  uniform vec3 uColorCyan;
  uniform vec3 uColorViolet;
  uniform vec3 uColorMagenta;

  varying float vProgress;
  varying float vSide;
  varying float vSeed;
  varying float vTone;
  varying float vTier;
  varying float vInteractBoost;

  void main() {
    float d = abs(vSide);
    float edgeMask = 1.0 - smoothstep(0.60, 1.0, d);

    float isPrimary = 1.0 - smoothstep(0.0, 0.5, vTier);
    float isWisp = smoothstep(1.2, 2.0, vTier);

    // Tiered tip fade: wisps & branches fade earlier and softer than primary streams
    float tipFadeStart = mix(0.58, 0.66, isPrimary) - isWisp * 0.08;
    float rootFade = smoothstep(0.0, 0.06, vProgress);
    float tipFade = 1.0 - smoothstep(tipFadeStart, 1.0, vProgress);
    float endFade = rootFade * tipFade;

    // Visual intensity hierarchy across tiers (applied to alpha only to avoid double-attenuation)
    // Boost Tier 1 branch distinction; allow selected Tier 2 wisps to fade softly into dark space
    float wispFade = mix(1.0, 0.45 + 0.55 * fract(vSeed * 1.73), isWisp);
    float tierOpacity = mix(0.78, 1.0, isPrimary) * mix(1.0, 0.50, isWisp) * wispFade;
    float filamentTierScale = mix(0.68, 1.0, isPrimary) * mix(1.0, 0.46, isWisp) * wispFade;

    // Restrained procedural plasma density variation & per-strand shimmer (smoothed to prevent popping)
    float strandShimmer = 0.84 + 0.16 * sin(vSeed * 4.7 + vProgress * 4.2 - uTime * 0.35);
    float densityBreakup = 0.88 + 0.12 * sin(vProgress * 7.0 + vSeed * 5.3 - uTime * 0.55) * cos(d * 3.0 + vProgress * 3.0);

    // Smooth, restrained traveling energy pulses per tendril
    float speed1 = 0.28 + fract(vSeed * 2.3) * 0.20 + uCursorActivity * 0.20;
    float phase1 = fract(vProgress * 0.95 - uTime * speed1 + vSeed * 4.7);
    float p1 = (phase1 - 0.5) * 2.1;
    float primaryPulse = exp(-(p1 * p1)) * 0.72;

    float speed2 = speed1 * 1.38 + 0.10;
    float phase2 = fract(vProgress * 1.35 - uTime * speed2 + vSeed * 8.1);
    float p2 = (phase2 - 0.5) * 2.8;
    float secondaryPulse = exp(-(p2 * p2)) * 0.34;

    float combinedPulse = clamp(primaryPulse + secondaryPulse, 0.0, 0.82);
    float colorShift = 0.5 + 0.5 * sin(vSeed * 5.3 + vProgress * 4.2 - uTime * 0.35);

    vec3 passColor = vec3(0.0);
    float passAlpha = 0.0;

    if (uLayerMode < 0.5) {
      // Pass 1: Broad, visible royal-blue & violet outer aura
      float falloff = exp(-d * d * 2.35) * edgeMask;
      vec3 auraColor = mix(uColorRoyalBlue, uColorViolet, 0.45 + 0.40 * vTone);
      auraColor = mix(auraColor, uColorMagenta, colorShift * 0.44);

      passColor = auraColor * (0.70 + combinedPulse * 0.26 + vInteractBoost * 0.30) * strandShimmer;
      passAlpha = falloff * endFade * tierOpacity * densityBreakup * (0.22 + 0.12 * combinedPulse + vInteractBoost * 0.14);
    } else if (uLayerMode < 1.5) {
      // Pass 2: Softer, organic electric-blue, violet & magenta plasma body
      float falloff = exp(-d * d * 3.2) * edgeMask;
      vec3 bodyColor = mix(uColorElectricBlue, uColorViolet, 0.35 + 0.45 * vTone);
      bodyColor = mix(bodyColor, uColorMagenta, smoothstep(0.45, 0.95, colorShift) * (0.35 + 0.35 * vTone));

      passColor = bodyColor * (0.72 + combinedPulse * 0.32 + vInteractBoost * 0.34) * strandShimmer;
      passAlpha = falloff * endFade * tierOpacity * densityBreakup * (0.26 + 0.16 * combinedPulse + vInteractBoost * 0.18);
    } else {
      // Pass 3: Narrow, bright electric-blue -> cyan inner filament (prevent intersection hotspots)
      float falloff = exp(-d * d * 7.2) * edgeMask;
      vec3 filamentColor = mix(uColorElectricBlue, uColorCyan, clamp(0.52 + primaryPulse * 0.32, 0.0, 1.0));
      filamentColor = mix(filamentColor, uColorViolet, vTone * 0.28);

      passColor = filamentColor * (0.72 + combinedPulse * 0.32 + vInteractBoost * 0.34) * strandShimmer;
      passAlpha = falloff * endFade * filamentTierScale * (0.32 + 0.22 * combinedPulse + vInteractBoost * 0.18);
    }

    passAlpha = clamp(passAlpha * mix(1.0, uActivityIntensity, 0.35), 0.0, 0.85);
    if (passAlpha < 0.003) discard;

    gl_FragColor = vec4(passColor * mix(1.0, uActivityIntensity, 0.65), passAlpha);
  }
`;

export const tendrilParticleVertexShader = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec3 uCursorDir;
  uniform float uCursorStrength;
  uniform float uCursorActivity;
  uniform vec3 uClickDir;
  uniform float uClickPulse;
  uniform float uClickProgress;
  uniform float uBurstEnergy;
  uniform float uBurstWave;
  uniform float uTendrilExtension;

  attribute vec3 aRootDir;
  attribute float aProgress;
  attribute float aSeed;
  attribute float aSize;
  attribute float aTone;

  varying float vAlpha;
  varying float vTone;

  ${tendrilMotionGLSL}

  void main() {
    float interactBoost = 0.0;
    vec3 surfaceAnchor = normalize(aRootDir) * 1.38;
    vec3 flowedPos = position + computePlasmaFlow(aRootDir, aProgress, aSeed, uTime, uCursorActivity, uBurstEnergy);
    vec3 retractedPos = mix(surfaceAnchor, flowedPos, uTendrilExtension);
    vec3 pos = applyInteractionField(
      retractedPos,
      aProgress,
      aRootDir,
      uCursorDir,
      uCursorStrength,
      uCursorActivity,
      uClickDir,
      uClickPulse,
      uClickProgress,
      uTime,
      interactBoost
    );

    float fade = smoothstep(0.06, 0.20, aProgress) * (1.0 - smoothstep(0.68, 1.0, aProgress));
    float twinkle = 0.48 + 0.52 * sin(uTime * 1.9 + aSeed * 19.0 + aProgress * 8.0);

    vAlpha = fade * twinkle * (0.36 + interactBoost * 0.45);
    vTone = aTone;

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * uPixelRatio * (10.0 / -mvPos.z);
    gl_Position = projectionMatrix * mvPos;
  }
`;

export const tendrilParticleFragmentShader = /* glsl */ `
  uniform vec3 uColorCyan;
  uniform vec3 uColorMagenta;

  varying float vAlpha;
  varying float vTone;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float dist = length(uv);
    if (dist > 0.5) discard;

    float glow = exp(-dist * dist * 16.0);
    vec3 color = mix(uColorCyan, uColorMagenta, vTone * 0.65);

    gl_FragColor = vec4(color * 0.95, glow * vAlpha);
  }
`;
