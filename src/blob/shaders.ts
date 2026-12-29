export const blobVert = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const blobSimFrag = `
precision highp float;
precision highp int;

varying vec2 vUv;

uniform sampler2D uPrev;
uniform sampler2D uCurr;
uniform sampler2D uRadii;
uniform vec2 uTexel;
uniform vec2 uSimSize;
uniform vec2 uCenter;
uniform vec2 uBlobMin;
uniform vec2 uBlobMax;
uniform float uFit;
uniform float uBreath;
uniform float uDamping;
uniform float uEncode;
uniform float uManual;
uniform vec3 uDrops[16];
uniform int uDropCount;
uniform float uDropRadius;

const float TAU = 6.28318530718;
const float RADIUS_SCALE = 512.0;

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

float decodeH(vec4 c) {
  return finiteOrZero(mix(c.r, c.r * 2.0 - 1.0, uEncode));
}

vec4 encodeH(float h) {
  float safe = finiteOrZero(h);
  float encoded = mix(safe, safe * 0.5 + 0.5, uEncode);
  return vec4(encoded, 0.0, 0.0, 1.0);
}

float decodeRadius(vec2 uv) {
  vec4 c = texture2D(uRadii, uv);
  float packedBits = c.r * 255.0 * 256.0 + c.g * 255.0;
  return packedBits / 65535.0 * RADIUS_SCALE;
}

float radiusAt(float ang) {
  float t = fract(ang / TAU);
  float x = t * 64.0;
  float i0 = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float i1 = mod(i0 + 1.0, 64.0);
  float r0 = decodeRadius(vec2((i0 + 0.5) / 64.0, 0.5));
  float r1 = decodeRadius(vec2((i1 + 0.5) / 64.0, 0.5));
  return mix(r0, r1, f);
}

vec2 uvToImg(vec2 uv) {
  return vec2(
    mix(uBlobMin.x, uBlobMax.x, uv.x),
    mix(uBlobMax.y, uBlobMin.y, uv.y)
  );
}

vec2 imgToUv(vec2 img) {
  vec2 span = max(uBlobMax - uBlobMin, vec2(1.0));
  return vec2((img.x - uBlobMin.x) / span.x, 1.0 - (img.y - uBlobMin.y) / span.y);
}

float waterSdf(vec2 img) {
  vec2 rel = img - uCenter;
  float r = length(rel);
  float ang = atan(rel.y, rel.x);
  float rim = radiusAt(ang) * uFit * uBreath;
  return r - max(rim - 5.0 * uFit, 8.0);
}

vec2 waterGrad(vec2 img) {
  float e = 1.6;
  float sx = waterSdf(img + vec2(e, 0.0)) - waterSdf(img - vec2(e, 0.0));
  float sy = waterSdf(img + vec2(0.0, e)) - waterSdf(img - vec2(0.0, e));
  return normalize(vec2(sx, sy) + vec2(0.0001));
}

float heightAt(sampler2D tex, vec2 uv) {
  vec2 img = uvToImg(uv);
  float sd = waterSdf(img);
  if (sd <= 0.0) return decodeH(sampleState(tex, clamp(uv, 0.0, 1.0)));
  vec2 n = waterGrad(img);
  vec2 mirrored = img - n * (sd * 2.0 + 1.4);
  if (waterSdf(mirrored) > 0.0) mirrored = img - n * (sd + 14.0 * uFit);
  if (waterSdf(mirrored) > 0.0) mirrored = uCenter;
  return decodeH(sampleState(tex, clamp(imgToUv(mirrored), 0.0, 1.0))) * 0.962;
}

void main() {
  vec2 img = uvToImg(vUv);
  if (waterSdf(img) > 1.25) {
    gl_FragColor = encodeH(0.0);
    return;
  }

  float curr = heightAt(uCurr, vUv);
  float prev = heightAt(uPrev, vUv);
  float l = heightAt(uCurr, vUv - vec2(uTexel.x, 0.0));
  float r = heightAt(uCurr, vUv + vec2(uTexel.x, 0.0));
  float d = heightAt(uCurr, vUv - vec2(0.0, uTexel.y));
  float u = heightAt(uCurr, vUv + vec2(0.0, uTexel.y));
  float next = (l + r + d + u) * 0.5 - prev;
  next *= uDamping;

  for (int i = 0; i < 16; i++) {
    if (i >= uDropCount) break;
    vec2 delta = vUv - uDrops[i].xy;
    float dist2 = dot(delta, delta);
    float radius = uDropRadius;
    next += uDrops[i].z * exp(-dist2 / (radius * radius));
    next -= uDrops[i].z * 0.42 * exp(-dist2 / (radius * radius * 0.28));
  }

  next = clamp(finiteOrZero(next), -1.35, 1.35);
  gl_FragColor = encodeH(next);
}
`;

export const blobFrag = `
precision highp float;
precision highp int;

varying vec2 vUv;

uniform sampler2D uGarden;
uniform sampler2D uText;
uniform sampler2D uRadii;
uniform sampler2D uHeight;
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform vec2 uGardenSize;
uniform vec2 uFocal;
uniform vec2 uBlobMin;
uniform vec2 uBlobMax;
uniform vec2 uSimSize;
uniform vec2 uPointer;
uniform float uFit;
uniform float uBreath;
uniform float uDpr;
uniform float uEncode;
uniform float uManual;
uniform float uQuiet;
uniform float uMotion;
uniform float uTouch;
uniform float uRefract;

const float IMG_W = 1200.0;
const float IMG_H = 630.0;
const float TAU = 6.28318530718;
const float RADIUS_SCALE = 512.0;

float finiteOrZero(float v) {
  return (v == v && abs(v) < 8.0) ? v : 0.0;
}

float decodeRadius(vec2 uv) {
  vec4 c = texture2D(uRadii, uv);
  float packedBits = c.r * 255.0 * 256.0 + c.g * 255.0;
  return packedBits / 65535.0 * RADIUS_SCALE;
}

float radiusAt(float ang) {
  float t = fract(ang / TAU);
  float x = t * 64.0;
  float i0 = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  float i1 = mod(i0 + 1.0, 64.0);
  float r0 = decodeRadius(vec2((i0 + 0.5) / 64.0, 0.5));
  float r1 = decodeRadius(vec2((i1 + 0.5) / 64.0, 0.5));
  return mix(r0, r1, f);
}

vec2 coverUv(vec2 frag) {
  float scale = max(uResolution.x / IMG_W, uResolution.y / IMG_H);
  vec2 drawn = vec2(IMG_W, IMG_H) * scale;
  vec2 origin = (uResolution - drawn) * 0.5;
  return (frag - origin) / scale;
}

vec2 blobToScreen(vec2 img) {
  float scale = max(uResolution.x / IMG_W, uResolution.y / IMG_H);
  vec2 drawn = vec2(IMG_W, IMG_H) * scale;
  vec2 origin = (uResolution - drawn) * 0.5;
  return origin + img * scale;
}

vec2 imageToUv(vec2 img) {
  return vec2(img.x / IMG_W, 1.0 - img.y / IMG_H);
}

vec2 gardenUv(vec2 frag) {
  vec2 size = max(uGardenSize, vec2(1.0));
  float scale = max(uResolution.x / size.x, uResolution.y / size.y);
  vec2 drawn = size * scale;
  vec2 origin = -(drawn - uResolution) * clamp(uFocal, vec2(0.0), vec2(1.0));
  vec2 px = (frag - origin) / scale;
  return vec2(px.x / size.x, 1.0 - px.y / size.y);
}

vec3 sampleGarden(vec2 img) {
  vec2 uv = clamp(gardenUv(blobToScreen(img)), vec2(0.001), vec2(0.999));
  return texture2D(uGarden, uv).rgb;
}

vec4 sampleText(vec2 img) {
  vec2 uv = imageToUv(img);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  return texture2D(uText, uv);
}

float sdfAt(vec2 img) {
  vec2 rel = img - uCenter;
  float r = length(rel);
  float ang = atan(rel.y, rel.x);
  return r - radiusAt(ang) * uFit * uBreath;
}

vec2 sdfNormal(vec2 img) {
  float e = 1.35;
  float sx = sdfAt(img + vec2(e, 0.0)) - sdfAt(img - vec2(e, 0.0));
  float sy = sdfAt(img + vec2(0.0, e)) - sdfAt(img - vec2(0.0, e));
  return normalize(vec2(sx, sy) + vec2(0.0001));
}

vec2 imgToSim(vec2 img) {
  vec2 span = max(uBlobMax - uBlobMin, vec2(1.0));
  return vec2((img.x - uBlobMin.x) / span.x, 1.0 - (img.y - uBlobMin.y) / span.y);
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

float sampleH(vec2 uv) {
  vec2 clamped = clamp(uv, vec2(0.0), vec2(1.0));
  return finiteOrZero(mix(sampleHeightTex(clamped).r, sampleHeightTex(clamped).r * 2.0 - 1.0, uEncode));
}

void main() {
  vec2 frag = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  vec2 img = coverUv(frag);
  vec3 garden = sampleGarden(img);

  float sd = sdfAt(img);
  float aa = 1.25;

  float shadowSd = sdfAt(img - vec2(1.5, 14.0) * uFit);
  float shadow = smoothstep(26.0 * uFit, -3.0 * uFit, shadowSd) * 0.20;
  garden *= 1.0 - shadow * (1.0 - smoothstep(-1.0, 8.0, sd));

  if (sd > aa) {
    gl_FragColor = vec4(garden, 1.0);
    return;
  }

  vec2 rel = img - uCenter;
  float r = length(rel);
  vec2 radial = rel / max(r, 0.001);
  vec2 outward = normalize(mix(radial, sdfNormal(img), 0.65));
  float edge = max(radiusAt(atan(rel.y, rel.x)) * uFit * uBreath, 1.0);
  float rn = clamp(r / edge, 0.0, 1.0);
  float depth = max(-sd, 0.0);

  float rimW = 28.0 * uFit;
  float rim = 1.0 - smoothstep(2.0 * uFit, rimW, depth);
  float rim2 = rim * rim;
  float rim3 = rim2 * rim;

  vec2 magnified = uCenter + rel / 1.10;
  float z = sqrt(max(0.0, 1.0 - rn * rn));
  float bend = (rn * rn * 16.0 + rim2 * 22.0) * uFit;
  vec2 refr = magnified + outward * bend;
  refr = mix(refr, img + outward * (6.0 + 12.0 * rim) * uFit, rim3 * 0.28);

  float h = 0.0;
  float dx = 0.0;
  float dy = 0.0;
  float slope = 0.0;
  float interior = smoothstep(rimW * 0.18, rimW * 0.92, depth);
  if (uQuiet < 0.5) {
    vec2 simUv = imgToSim(img);
    vec2 stepUv = vec2(0.0052, 0.0052);
    h = sampleH(simUv);
    float hx1 = sampleH(simUv + vec2(stepUv.x, 0.0));
    float hx0 = sampleH(simUv - vec2(stepUv.x, 0.0));
    float hy1 = sampleH(simUv + vec2(0.0, stepUv.y));
    float hy0 = sampleH(simUv - vec2(0.0, stepUv.y));
    dx = (hx1 - hx0) * 0.5;
    dy = (hy1 - hy0) * 0.5;
    slope = length(vec2(dx, dy));
    float curve = (hx1 + hx0 + hy1 + hy0) - 4.0 * h;
    float mag = clamp(1.0 + h * 0.85 * uMotion - curve * 2.8 * uMotion, 0.74, 1.42);
    vec2 water = vec2(dx, -dy) * uRefract * 620.0 * mag * uMotion;
    float waterLen = length(water);
    if (waterLen > 18.0) water *= 18.0 / waterLen;
    refr += water * interior;
  }

  float ca = (0.15 + 3.2 * rim3) * uFit;
  vec2 refrR = refr + outward * ca;
  vec2 refrB = refr - outward * ca;

  vec3 col;
  col.r = sampleGarden(refrR).r;
  col.g = sampleGarden(refr).g;
  col.b = sampleGarden(refrB).b;

  vec4 tr = sampleText(mix(refrR, refr, 0.55));
  vec4 tg = sampleText(refr);
  vec4 tb = sampleText(mix(refrB, refr, 0.55));
  float ta = max(tg.a, max(tr.a, tb.a));
  vec3 textCol = vec3(tr.r, tg.g, tb.b);
  col = mix(col, textCol, clamp(ta, 0.0, 1.0));

  col = mix(col, col * vec3(0.99, 0.995, 1.008) + vec3(0.008, 0.01, 0.012), 0.08 + 0.06 * rim);

  vec3 n = normalize(vec3(outward * pow(max(rn, 0.001), 0.62), max(z, 0.10)));
  vec3 light = normalize(vec3(-0.38, -0.70, 0.60));
  vec3 halfv = normalize(light + vec3(0.0, 0.0, 1.0));
  float facing = max(dot(n, halfv), 0.0);
  float spec = pow(facing, 64.0) * rim2;
  float specWide = pow(facing, 16.0) * rim3;
  col += vec3(1.0, 0.99, 0.96) * spec * 0.32;
  col += vec3(0.95, 0.97, 1.0) * specWide * 0.08;

  float topRim = rim2 * smoothstep(-0.05, 0.75, -outward.y);
  col += vec3(1.0, 0.995, 0.98) * topRim * 0.07;

  float fres = pow(1.0 - max(n.z, 0.0), 2.4);
  col += vec3(0.78, 0.87, 0.95) * fres * (0.03 + 0.08 * rim);

  float inner = smoothstep(rimW, rimW * 0.28, depth) * smoothstep(0.0, 6.0 * uFit, depth);
  col += vec3(0.90, 0.94, 0.98) * inner * 0.04;

  vec3 waveN = normalize(vec3(-dx * 14.0, dy * 14.0, 0.16));
  vec3 waveLight = normalize(vec3(-0.28, 0.62, 0.72));
  float waveSpec = pow(max(dot(waveN, waveLight), 0.0), 128.0);
  float crest = smoothstep(0.016, 0.048, slope) * smoothstep(0.018, 0.06, h);
  float shimmer = 0.72 + 0.28 * sin((img.x * 0.048 + img.y * 0.034) + h * 24.0);
  float ridge = pow(smoothstep(0.014, 0.046, slope), 1.7);
  float finger = length(blobToScreen(img) - blobToScreen(uPointer));
  float mute = uTouch * (1.0 - smoothstep(60.0, 74.0, finger));
  vec3 glint = vec3(1.0, 0.995, 0.97) * (waveSpec * 0.62 + crest * 0.30 * shimmer + ridge * 0.12 * shimmer);
  col += glint * uMotion * interior * (1.0 - mute);

  float lip = smoothstep(-1.8, 0.0, sd) * (1.0 - smoothstep(0.0, 1.35, sd));
  col = mix(col, vec3(0.94, 0.96, 0.98), lip * 0.08);
  col.r += lip * 0.02;
  col.b += lip * 0.04;

  float alpha = 1.0 - smoothstep(-aa, aa, sd);
  vec3 outc = mix(garden, col, alpha);
  gl_FragColor = vec4(outc, 1.0);
}
`;
