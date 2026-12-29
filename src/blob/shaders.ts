export const blobVert = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const blobFrag = `
precision highp float;
precision highp int;

varying vec2 vUv;

uniform sampler2D uGarden;
uniform sampler2D uText;
uniform sampler2D uRadii;
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform vec2 uGardenSize;
uniform vec2 uFocal;
uniform float uFit;
uniform float uDpr;

const float IMG_W = 1200.0;
const float IMG_H = 630.0;
const float TAU = 6.28318530718;
const float RADIUS_SCALE = 512.0;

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
  return r - radiusAt(ang) * uFit;
}

vec2 sdfNormal(vec2 img) {
  float e = 1.35;
  float sx = sdfAt(img + vec2(e, 0.0)) - sdfAt(img - vec2(e, 0.0));
  float sy = sdfAt(img + vec2(0.0, e)) - sdfAt(img - vec2(0.0, e));
  return normalize(vec2(sx, sy) + vec2(0.0001));
}

void main() {
  vec2 frag = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  vec2 img = coverUv(frag);
  vec3 garden = sampleGarden(img);

  float sd = sdfAt(img);
  float aa = 1.25;

  // Soft contact shadow on the sand, dropped slightly downward.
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
  float edge = max(radiusAt(atan(rel.y, rel.x)) * uFit, 1.0);
  float rn = clamp(r / edge, 0.0, 1.0);
  float depth = max(-sd, 0.0);

  // Thick glassy rim. Interior stays a mild magnifier; the rim bends hard.
  float rimW = 28.0 * uFit;
  float rim = 1.0 - smoothstep(2.0 * uFit, rimW, depth);
  float rim2 = rim * rim;
  float rim3 = rim2 * rim;

  vec2 magnified = uCenter + rel / 1.10;
  // Dome lens: stronger bending toward the rim, sampling slightly outward.
  float z = sqrt(max(0.0, 1.0 - rn * rn));
  float bend = (rn * rn * 16.0 + rim2 * 22.0) * uFit;
  vec2 refr = magnified + outward * bend;
  // Near the rim, pull in a compressed view of the garden just outside.
  refr = mix(refr, img + outward * (6.0 + 12.0 * rim) * uFit, rim3 * 0.28);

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

  // Clear water: a hair cooler than the sand, still see-through.
  col = mix(col, col * vec3(0.99, 0.995, 1.008) + vec3(0.008, 0.01, 0.012), 0.08 + 0.06 * rim);

  vec3 n = normalize(vec3(outward * pow(max(rn, 0.001), 0.62), max(z, 0.10)));
  vec3 light = normalize(vec3(-0.38, -0.70, 0.60));
  vec3 halfv = normalize(light + vec3(0.0, 0.0, 1.0));
  float facing = max(dot(n, halfv), 0.0);
  float spec = pow(facing, 64.0) * rim2;
  float specWide = pow(facing, 16.0) * rim3;
  col += vec3(1.0, 0.99, 0.96) * spec * 0.32;
  col += vec3(0.95, 0.97, 1.0) * specWide * 0.08;

  // Upper rim catches a narrow glass streak, matching the thumbnail.
  float topRim = rim2 * smoothstep(-0.05, 0.75, -outward.y);
  col += vec3(1.0, 0.995, 0.98) * topRim * 0.07;

  float fres = pow(1.0 - max(n.z, 0.0), 2.4);
  col += vec3(0.78, 0.87, 0.95) * fres * (0.03 + 0.08 * rim);

  float inner = smoothstep(rimW, rimW * 0.28, depth) * smoothstep(0.0, 6.0 * uFit, depth);
  col += vec3(0.90, 0.94, 0.98) * inner * 0.04;

  float lip = smoothstep(-1.8, 0.0, sd) * (1.0 - smoothstep(0.0, 1.35, sd));
  col = mix(col, vec3(0.94, 0.96, 0.98), lip * 0.08);
  col.r += lip * 0.02;
  col.b += lip * 0.04;

  float alpha = 1.0 - smoothstep(-aa, aa, sd);
  vec3 outc = mix(garden, col, alpha);
  gl_FragColor = vec4(outc, 1.0);
}
`;
