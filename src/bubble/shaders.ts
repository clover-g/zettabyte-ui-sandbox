export const bubbleVert = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

export const bubbleFrag = `
precision highp float;
precision highp int;

varying vec2 vUv;

uniform sampler2D uCard;
uniform vec2 uResolution;
uniform vec2 uCenter;
uniform vec2 uHalf;
uniform float uRadius;
uniform vec2 uPointer;
uniform float uNear;
uniform float uTime;
uniform float uMotion;
uniform float uPulse;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.2, 9.1);
    a *= 0.5;
  }
  return v;
}

float sdRound(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 film(float phase) {
  vec3 c = 0.5 + 0.5 * cos(6.2831853 * (phase + vec3(0.00, 0.27, 0.54)));
  // Bias the spectrum toward magenta, cyan, green, and gold.
  c.r = pow(c.r, 0.82);
  c.g = pow(c.g, 0.90);
  c.b = pow(min(c.b * 1.08, 1.0), 0.78);
  return c;
}

void main() {
  vec2 frag = vec2(vUv.x, 1.0 - vUv.y) * uResolution;
  vec2 p = frag - uCenter;
  vec3 bg = vec3(0.027, 0.027, 0.035);

  float t = uTime * mix(0.18, 1.0, uMotion);
  float distPtr = length(frag - uPointer);
  float prox = uNear * exp(-distPtr / 118.0);
  prox = clamp(prox + uPulse * exp(-distPtr / 160.0), 0.0, 1.4);

  vec2 warp = vec2(
    fbm(p * 0.018 + vec2(t * 0.35, -t * 0.22)),
    fbm(p * 0.018 + vec2(4.7 - t * 0.28, t * 0.31))
  ) - 0.5;

  float ang = atan(p.y, p.x);
  float travel = sin(ang * 5.0 - t * 1.65 + prox * 3.4);
  float wobble = (warp.x * 7.5 + travel * 2.4) * (0.35 + 0.9 * prox) * mix(0.35, 1.0, uMotion);

  float sd = sdRound(p + warp * (1.6 + 3.2 * prox) * uMotion, uHalf, uRadius);
  sd += wobble;

  // Rim bulges toward a nearby pointer.
  vec2 toPtr = uPointer - frag;
  float facing = max(dot(normalize(p + vec2(0.001)), normalize(toPtr + vec2(0.001))), 0.0);
  float bulge = prox * 8.5 * facing * exp(-abs(sd) * 0.07) * uMotion;
  sd -= bulge;

  float band = 1.0 - smoothstep(0.0, 16.0, abs(sd));
  float outer = 1.0 - smoothstep(0.0, 22.0, max(sd, 0.0));
  float innerEdge = smoothstep(-18.0, -2.0, sd) * (1.0 - smoothstep(-0.5, 2.0, sd));

  float view = 0.42 + 0.58 * (1.0 - clamp(abs(sd) / 16.0, 0.0, 1.0));
  float phase = view * 1.7 + fbm(p * 0.03 + vec2(t * 0.4, ang)) * 1.8 + travel * 0.18 + prox * 0.35;
  vec3 irid = film(phase);
  vec3 irid2 = film(phase + 0.33 + warp.y);
  irid = mix(irid, irid2, 0.35);

  float glowAmt = (0.34 + 0.86 * prox) * mix(0.55, 1.0, uMotion);
  vec3 glow = irid * band * glowAmt;
  glow += irid * outer * 0.16 * glowAmt;

  if (sd > 1.4) {
    vec3 outc = bg + glow * (0.55 + 0.45 * outer);
    gl_FragColor = vec4(outc, 1.0);
    return;
  }

  vec2 halfSafe = max(uHalf, vec2(1.0));
  vec2 uv = (p + uHalf) / (uHalf * 2.0);
  // Refractive wobble stays near the edge.
  vec2 n = normalize(vec2(
    sdRound(p + vec2(1.2, 0.0), uHalf, uRadius) - sdRound(p - vec2(1.2, 0.0), uHalf, uRadius),
    sdRound(p + vec2(0.0, 1.2), uHalf, uRadius) - sdRound(p - vec2(0.0, 1.2), uHalf, uRadius)
  ) + vec2(0.0001));
  float edgePull = innerEdge * (0.28 + 0.7 * prox) * uMotion;
  vec2 refr = uv + (n * (1.1 + 1.8 * prox) + warp * 1.1) * edgePull / (halfSafe * 2.0);
  refr = clamp(refr, vec2(0.001), vec2(0.999));
  vec3 card = texture2D(uCard, refr).rgb;

  float rim = smoothstep(-14.0, -1.0, sd);
  card = mix(card, card + irid * 0.42, rim * (0.28 + 0.55 * prox));
  card += irid * rim * 0.22 * glowAmt;

  float alpha = 1.0 - smoothstep(-1.2, 1.4, sd);
  vec3 outc = mix(bg + glow, card, alpha);
  gl_FragColor = vec4(outc, 1.0);
}
`;
