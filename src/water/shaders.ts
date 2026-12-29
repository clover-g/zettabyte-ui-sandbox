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
uniform sampler2D uState;
uniform vec2 uResolution;
uniform vec2 uImageSize;
uniform vec2 uSimTexel;
uniform vec2 uSimSize;
uniform vec4 uPanel;
uniform float uRadius;
uniform float uEncode;
uniform float uManual;
uniform float uPerturbance;
uniform float uMotion;
uniform float uStacked;

float finiteOrZero(float v) {
  return (v == v && abs(v) < 8.0) ? v : 0.0;
}

vec4 sampleStateTex(vec2 uv) {
  if (uManual < 0.5) return texture2D(uState, uv);
  vec2 size = max(uSimSize, vec2(1.0));
  vec2 coord = uv * size - 0.5;
  vec2 base = floor(coord);
  vec2 f = fract(coord);
  vec2 inv = 1.0 / size;
  vec2 uv00 = (base + vec2(0.5, 0.5)) * inv;
  vec4 c00 = texture2D(uState, clamp(uv00, 0.0, 1.0));
  vec4 c10 = texture2D(uState, clamp(uv00 + vec2(inv.x, 0.0), 0.0, 1.0));
  vec4 c01 = texture2D(uState, clamp(uv00 + vec2(0.0, inv.y), 0.0, 1.0));
  vec4 c11 = texture2D(uState, clamp(uv00 + inv, 0.0, 1.0));
  return mix(mix(c00, c10, f.x), mix(c01, c11, f.x), f.y);
}

float decodeH(vec4 c) {
  float h = uEncode > 0.5 ? c.r * 4.0 - 2.0 : c.r;
  return finiteOrZero(h);
}

float sampleH(vec2 uv) {
  return decodeH(sampleStateTex(uv));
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
  return scaled;
}

float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 mood(vec3 color, vec2 uv) {
  color *= vec3(0.92, 0.86, 0.76);
  float vig = smoothstep(0.95, 0.28, length(uv - 0.5));
  color *= mix(0.62, 1.0, vig);
  return color;
}

vec3 sampleBg(vec2 uv) {
  vec2 covered = coverUv(uv);
  vec3 color = texture2D(uBg, clamp(covered, 0.001, 0.999)).rgb;
  return mood(color, uv);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 screenUv = frag / uResolution;
  vec3 bg = sampleBg(screenUv);

  vec2 panelCenter = uPanel.xy + uPanel.zw * 0.5;
  vec2 halfSize = uPanel.zw * 0.5;
  float sd = sdRoundBox(frag - panelCenter, halfSize, uRadius);
  float mask = 1.0 - smoothstep(-1.25, 1.25, sd);

  if (mask <= 0.001) {
    float shadow = smoothstep(34.0, 1.5, sd);
    gl_FragColor = vec4(bg * (1.0 - shadow * 0.42), 1.0);
    return;
  }

  vec2 panelUv = (frag - uPanel.xy) / max(uPanel.zw, vec2(1.0));
  float height = sampleH(panelUv);
  float heightX = sampleH(panelUv + vec2(uSimTexel.x, 0.0));
  float heightY = sampleH(panelUv + vec2(0.0, uSimTexel.y));

  vec2 grad = vec2(heightX - height, heightY - height);
  float mag = length(grad);
  vec3 dx = vec3(uSimTexel.x, grad.x, 0.0);
  vec3 dy = vec3(0.0, grad.y, uSimTexel.y);
  vec3 crossed = cross(dy, dx);
  vec2 slope = length(crossed) > 1e-6 ? -normalize(crossed).xz : vec2(0.0);
  float bend = smoothstep(0.0014, 0.008, mag);
  vec2 offset = slope * uPerturbance * bend * uMotion;

  vec3 refr = bend > 0.001 ? sampleBg(screenUv + offset) : bg;

  float frostZone = mix(
    1.0 - smoothstep(0.30, 0.37, panelUv.x),
    smoothstep(0.52, 0.62, panelUv.y),
    uStacked
  );

  vec3 glass = refr;
  if (frostZone > 0.01) {
    glass = mix(glass, glass * 0.46 + vec3(0.035, 0.028, 0.022), frostZone * 0.62);
  }

  float crest = smoothstep(0.015, 0.22, height);
  glass += vec3(0.12, 0.10, 0.08) * crest * uMotion;

  float specular = bend * pow(max(0.0, dot(slope, vec2(-0.514, 0.858))), 4.0);
  glass += vec3(1.0, 0.97, 0.90) * specular * 0.62 * uMotion;

  float rim = smoothstep(2.2, 0.2, abs(sd + 1.0));
  glass += vec3(1.0, 0.98, 0.94) * rim * 0.72;

  float inner = smoothstep(-18.0, -1.5, sd);
  glass *= mix(0.94, 1.0, inner);

  vec3 color = mix(bg, glass, mask);
  gl_FragColor = vec4(color, 1.0);
}
`;
