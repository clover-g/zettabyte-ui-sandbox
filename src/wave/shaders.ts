export const fullscreenVert = /* glsl */ `
precision highp float;
precision highp int;
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const simFrag = /* glsl */ `
precision highp float;
precision highp int;
varying vec2 vUv;
uniform sampler2D uState;
uniform vec2 uTexel;
uniform vec2 uSimSize;
uniform float uDamping;
uniform float uEncode;
uniform float uManual;
uniform vec4 uDrops[12];
uniform int uDropCount;

const float PI = 3.141592653589793;

float finiteOrZero(float v) {
  return (v == v && abs(v) < 8.0) ? v : 0.0;
}

vec4 sampleState(sampler2D tex, vec2 uv) {
  if (uManual < 0.5) return texture2D(tex, uv);
  vec2 size = max(uSimSize, vec2(1.0));
  vec2 coord = uv * size - 0.5;
  vec2 base = floor(coord);
  vec2 f = fract(coord);
  vec2 inv = 1.0 / size;
  vec2 uv00 = (base + vec2(0.5, 0.5)) * inv;
  vec4 c00 = texture2D(tex, clamp(uv00, 0.0, 1.0));
  vec4 c10 = texture2D(tex, clamp(uv00 + vec2(inv.x, 0.0), 0.0, 1.0));
  vec4 c01 = texture2D(tex, clamp(uv00 + vec2(0.0, inv.y), 0.0, 1.0));
  vec4 c11 = texture2D(tex, clamp(uv00 + inv, 0.0, 1.0));
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

vec2 decodeState(vec4 c) {
  vec2 s = uEncode > 0.5 ? c.rg * 4.0 - 2.0 : c.rg;
  return vec2(finiteOrZero(s.x), finiteOrZero(s.y));
}

vec4 encodeState(vec2 s) {
  vec2 safe = vec2(finiteOrZero(s.x), finiteOrZero(s.y));
  if (uEncode > 0.5) return vec4(safe * 0.25 + 0.5, 0.0, 1.0);
  return vec4(safe, 0.0, 1.0);
}

void main() {
  vec2 info = decodeState(sampleState(uState, vUv));
  float left = decodeState(sampleState(uState, vUv - vec2(uTexel.x, 0.0))).r;
  float right = decodeState(sampleState(uState, vUv + vec2(uTexel.x, 0.0))).r;
  float down = decodeState(sampleState(uState, vUv - vec2(0.0, uTexel.y))).r;
  float up = decodeState(sampleState(uState, vUv + vec2(0.0, uTexel.y))).r;
  float average = (left + right + down + up) * 0.25;
  info.g += (average - info.r) * 2.0;
  info.g *= uDamping;
  info.r += info.g;

  for (int i = 0; i < 12; i++) {
    if (i >= uDropCount) break;
    vec2 delta = (vUv - uDrops[i].xy) * uSimSize;
    float radius = max(uDrops[i].z, 1.0);
    float drop = max(0.0, 1.0 - length(delta) / radius);
    drop = 0.5 - cos(drop * PI) * 0.5;
    info.r += drop * uDrops[i].w;
  }

  info.r = clamp(finiteOrZero(info.r), -1.8, 1.8);
  info.g = clamp(finiteOrZero(info.g), -1.8, 1.8);
  gl_FragColor = encodeState(info);
}
`;

export const displayFrag = /* glsl */ `
precision highp float;
precision highp int;
varying vec2 vUv;
uniform sampler2D uBg;
uniform sampler2D uHeight;
uniform vec2 uResolution;
uniform vec2 uImageSize;
uniform vec2 uSimSize;
uniform vec4 uPanel;
uniform float uRadius;
uniform float uEncode;
uniform float uManual;
uniform float uRefract;
uniform float uMotion;
uniform float uStacked;
uniform float uQuiet;
uniform vec2 uPointer;
uniform vec2 uCoverBias;
uniform float uFlash;
uniform float uTouch;
uniform float uDpr;
uniform vec3 uFreshDrops[16];
uniform int uFreshCount;

float finiteOrZero(float v) {
  return (v == v && abs(v) < 8.0) ? v : 0.0;
}

vec4 sampleHeightTex(vec2 uv) {
  if (uManual < 0.5) return texture2D(uHeight, uv);
  vec2 size = max(uSimSize, vec2(1.0));
  vec2 coord = uv * size - 0.5;
  vec2 base = floor(coord);
  vec2 f = fract(coord);
  vec2 inv = 1.0 / size;
  vec2 uv00 = (base + vec2(0.5, 0.5)) * inv;
  vec4 c00 = texture2D(uHeight, clamp(uv00, 0.0, 1.0));
  vec4 c10 = texture2D(uHeight, clamp(uv00 + vec2(inv.x, 0.0), 0.0, 1.0));
  vec4 c01 = texture2D(uHeight, clamp(uv00 + vec2(0.0, inv.y), 0.0, 1.0));
  vec4 c11 = texture2D(uHeight, clamp(uv00 + inv, 0.0, 1.0));
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

float decodeH(vec4 c) {
  float h = uEncode > 0.5 ? c.r * 4.0 - 2.0 : c.r;
  return finiteOrZero(h);
}

float sampleH(vec2 uv) {
  return decodeH(sampleHeightTex(uv));
}

vec2 coverUv(vec2 uv) {
  float screenAspect = uResolution.x / uResolution.y;
  float imageAspect = uImageSize.x / uImageSize.y;
  vec2 scaled = uv;
  if (screenAspect > imageAspect) {
    scaled.y = (uv.y - 0.5) * (imageAspect / screenAspect) + 0.5;
  } else {
    scaled.x = (uv.x - 0.5) * (screenAspect / imageAspect) + 0.5;
  }
  return scaled + uCoverBias;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec2 roundBoxGrad(vec2 p, vec2 b, float r) {
  vec2 s = vec2(p.x < 0.0 ? -1.0 : 1.0, p.y < 0.0 ? -1.0 : 1.0);
  vec2 q = abs(p) - b + r;
  vec2 g;
  if (q.x > 0.0 && q.y > 0.0) {
    g = normalize(q);
  } else if (q.x > q.y) {
    g = vec2(1.0, 0.0);
  } else {
    g = vec2(0.0, 1.0);
  }
  return g * s;
}

vec2 panelCenterSafe(vec4 panel) {
  return panel.xy + panel.zw * 0.5;
}

float sdPanel(vec2 frag) {
  vec2 panelCenter = uPanel.xy + uPanel.zw * 0.5;
  vec2 halfSize = uPanel.zw * 0.5;
  return sdRoundBox(frag - panelCenter, halfSize, uRadius);
}

vec3 sampleBg(vec2 uv) {
  return texture2D(uBg, clamp(coverUv(uv), 0.001, 0.999)).rgb;
}

float smootherstep(float edge0, float edge1, float x) {
  float t = clamp((x - edge0) / max(edge1 - edge0, 0.0001), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 screenUv = frag / uResolution;
  vec3 bg = sampleBg(screenUv);

  float sd = sdPanel(frag);
  float mask = 1.0 - smoothstep(-1.15, 1.15, sd);

  if (mask <= 0.001) {
    float shadow = smoothstep(42.0, 1.5, sd);
    gl_FragColor = vec4(0.0, 0.0, 0.0, shadow * 0.42);
    return;
  }

  vec2 panelCenter = uPanel.xy + uPanel.zw * 0.5;
  vec2 panelCenterUv = panelCenter / uResolution;
  float px = max(uResolution.y / 800.0, 1.0);
  vec2 halfSize = uPanel.zw * 0.5;
  vec2 p = frag - panelCenter;
  vec2 outward = roundBoxGrad(p, halfSize, uRadius);
  vec2 inwardN = -outward;
  vec2 cornerQ = abs(p) - halfSize + uRadius;
  float cornerAmt = smoothstep(-uRadius * 0.2, uRadius * 0.85, min(cornerQ.x, cornerQ.y));
  float bandW = mix(28.0, 40.0, cornerAmt) * px;
  float inside = max(-sd, 0.0);
  float bevelT = clamp(inside / max(bandW, 1.0), 0.0, 1.0);
  float bevelU = 1.0 - bevelT;
  float bevelSlope = bevelU / sqrt(bevelU * bevelU + 0.34 * 0.34);
  float bevelFade = 1.0 - smoothstep(0.0, 1.0, bevelT);
  vec2 interiorUv = panelCenterUv + (screenUv - panelCenterUv) / 1.05;
  float pullPx = bevelSlope * bevelFade * mix(7.5, 11.0, cornerAmt) * px;
  vec2 lensUv = interiorUv + inwardN * pullPx / uResolution;

  vec2 panelUv = (frag - uPanel.xy) / max(uPanel.zw, vec2(1.0));
  float h = 0.0;
  float dx = 0.0;
  float dy = 0.0;
  float slope = 0.0;
  float nhood = 0.0;
  vec2 sampleUv = lensUv;
  if (uQuiet < 0.5) {
    h = sampleH(panelUv);
    float hx1 = sampleH(panelUv + vec2(0.0072, 0.0));
    float hx0 = sampleH(panelUv - vec2(0.0072, 0.0));
    float hy1 = sampleH(panelUv + vec2(0.0, 0.0072));
    float hy0 = sampleH(panelUv - vec2(0.0, 0.0072));
    dx = (hx1 - hx0) * 0.5;
    dy = (hy1 - hy0) * 0.5;
    slope = length(vec2(dx, dy));
    nhood = (hx1 + hx0 + hy1 + hy0) * 0.25;
    float curve = (hx1 + hx0 + hy1 + hy0) - 4.0 * h;
    vec2 offset = vec2(dx, dy) * uRefract * uMotion;
    float offsetLen = length(offset);
    if (offsetLen > 0.168) offset *= 0.168 / offsetLen;
    float mag = clamp(1.0 + h * 0.72 * uMotion - curve * 2.4 * uMotion, 0.72, 1.38);
    vec2 n2 = vec2(dx, dy);
    float nLen = length(n2);
    vec2 localN = nLen > 0.0008 ? n2 / nLen : vec2(0.0);
    sampleUv = lensUv + offset * mag + localN * (mag - 1.0) * 0.046 * uMotion;
  }

  vec3 refr = sampleBg(sampleUv);

  float panelCssW = uPanel.z / max(uDpr, 0.001);
  float panelCssH = uPanel.w / max(uDpr, 0.001);
  float featherX = mix(0.16, 0.11, smootherstep(480.0, 760.0, panelCssW));
  float wanderX = ((valueNoise(vec2(panelUv.y * 2.15, 0.41)) - 0.5) * 6.4
    + (valueNoise(vec2(panelUv.y * 4.6, 2.3)) - 0.5) * 2.6) / max(panelCssW, 1.0);
  float edgeX = 0.382 + (panelUv.y - 0.5) * 0.020 + wanderX;
  float clearSide = smootherstep(edgeX - featherX * 0.5, edgeX + featherX * 0.5, panelUv.x);

  float featherY = 0.16;
  float wanderY = ((valueNoise(vec2(panelUv.x * 2.05, 1.17)) - 0.5) * 5.2
    + (valueNoise(vec2(panelUv.x * 4.4, 3.6)) - 0.5) * 2.2) / max(panelCssH, 1.0);
  float edgeY = 0.49 + (panelUv.x - 0.5) * 0.016 + wanderY;
  float clearStack = 1.0 - smootherstep(edgeY - featherY * 0.5, edgeY + featherY * 0.5, panelUv.y);
  float clearAmt = mix(clearSide, clearStack, uStacked);

  vec3 frost = refr;
  if (uQuiet < 0.5) {
    frost = (
      sampleBg(sampleUv) +
      sampleBg(sampleUv + vec2(0.0034, 0.0014)) +
      sampleBg(sampleUv + vec2(-0.0026, 0.0022)) +
      sampleBg(sampleUv + vec2(0.0014, -0.0028))
    ) * 0.25;
  }

  vec2 pointerFrag = vec2(uPanel.x + uPointer.x * uPanel.z, uPanel.y + uPointer.y * uPanel.w);
  float distCss = length(frag - pointerFrag) / max(uDpr, 0.001);
  float muteBoost = uTouch * (1.0 - smoothstep(60.0, 74.0, distCss));
  for (int i = 0; i < 16; i++) {
    if (i >= uFreshCount) break;
    vec2 dropFrag = vec2(
      uPanel.x + uFreshDrops[i].x * uPanel.z,
      uPanel.y + uFreshDrops[i].y * uPanel.w
    );
    float dropDist = length(frag - dropFrag) / max(uDpr, 0.001);
    float nearDrop = 1.0 - smoothstep(48.0, 64.0, dropDist);
    muteBoost = max(muteBoost, nearDrop * uFreshDrops[i].z);
  }
  float boostKeep = 1.0 - muteBoost;

  float darkAmt = 1.0 - clearAmt;
  float frostAmt = mix(0.035, 0.32, darkAmt);
  vec3 baseGlass = mix(refr, frost, frostAmt);
  vec3 smoked = mix(baseGlass, vec3(0.006, 0.006, 0.007), 0.94);
  vec3 glass = mix(smoked, baseGlass, clearAmt);
  glass *= mix(1.0, mix(1.015, 1.0, muteBoost), clearAmt);

  vec3 normal = normalize(vec3(-dx * 14.0, -dy * 14.0, 0.16));
  vec3 lightDir = normalize(vec3(-0.28 + (uPointer.x - 0.5) * 0.35, 0.62, 0.72));
  float spec = pow(max(dot(normal, lightDir), 0.0), 128.0);
  float crest = smoothstep(0.010, 0.042, slope) * smoothstep(0.012, 0.05, h);
  float wobble = 0.68 + 0.32 * sin((panelUv.x * 58.0 + panelUv.y * 41.0) + h * 24.0);
  float ridge = pow(smoothstep(0.008, 0.038, slope), 1.7);
  vec3 sparkle = vec3(1.0, 0.995, 0.97) * (spec * 1.85 + crest * 0.92 * wobble + ridge * 0.40 * wobble) * uMotion;
  float fresh = uFlash * smoothstep(0.004, 0.024, slope);
  float darkSide = 1.0 - clearAmt;
  float keep = mix(1.0, mix(0.16, 0.045, darkSide), fresh);
  glass += sparkle * keep * boostKeep;

  vec2 edgeN = outward;
  float rim = smoothstep(1.85, 0.08, abs(sd));
  float rimLit = 0.70 + 0.30 * clamp(edgeN.y, 0.0, 1.0) + 0.14 * clamp(-edgeN.x, 0.0, 1.0);
  glass += vec3(0.98, 0.99, 1.0) * rim * rimLit * boostKeep;

  float edgeShade = smoothstep(-11.0, -1.2, sd);
  glass *= mix(0.70, 1.0, edgeShade);
  float inner = smoothstep(-22.0, -3.0, sd);
  glass *= mix(0.90, 1.0, inner);

  vec2 sheenUv = panelUv - uPointer;
  float streak = exp(-pow(sheenUv.x * 2.1 + sheenUv.y * 0.55, 2.0) * 4.2);
  streak *= smoothstep(-0.05, 0.35, panelUv.y) * 0.10;
  glass += vec3(1.0) * streak * boostKeep;

  gl_FragColor = vec4(glass, mask);
}
`;
