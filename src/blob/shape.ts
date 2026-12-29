/** Resting outline traced from the site thumbnail, in og.jpg pixels (1200×630). */
export const IMAGE_W = 1200;
export const IMAGE_H = 630;
export const POINT_COUNT = 64;
export const REST_CENTER = { x: 600, y: 302 };

/** Clean Pixabay garden plate. Focal point keeps the stone and raked rings in frame. */
export const GARDEN_URL = "/garden-replica.jpg";
export const GARDEN_FOCAL = { x: 0.64, y: 0.4 };

/** Idle breath stays at or under 1% of the resting radius. */
export const BREATH_MAX = 0.008;

/** Radius at angle i * 2π / 64. Angle 0 points right; y grows downward. */
export const REST_RADII: number[] = [
  312.89, 313.53, 312.53, 309.6, 304.16, 295.6, 283.73, 269.06, 252.71, 236.12, 220.55, 206.84, 195.26,
  185.86, 178.64, 173.76, 171.48, 172.01, 175.41, 181.6, 190.45, 201.8, 215.34, 230.38, 245.83, 260.29,
  272.6, 282.29, 289.78, 296.12, 302.28, 308.38, 313.42, 315.61, 313.29, 305.86, 294.16, 280.2, 266.21,
  253.66, 242.78, 232.72, 222.38, 211.17, 199.5, 188.59, 179.88, 174.43, 172.58, 174.06, 178.31, 184.84,
  193.34, 203.62, 215.44, 228.37, 241.89, 255.41, 268.4, 280.39, 290.93, 299.61, 306.15, 310.51,
];

export function restRadius(index: number): number {
  return REST_RADII[((index % POINT_COUNT) + POINT_COUNT) % POINT_COUNT] ?? 200;
}

export function radiusAt(angle: number): number {
  const tau = Math.PI * 2;
  let t = angle / tau;
  t -= Math.floor(t);
  const x = t * POINT_COUNT;
  const i0 = Math.floor(x) % POINT_COUNT;
  const i1 = (i0 + 1) % POINT_COUNT;
  const f = x - Math.floor(x);
  const smooth = f * f * (3 - 2 * f);
  return restRadius(i0) + (restRadius(i1) - restRadius(i0)) * smooth;
}

/** Half-extents of the resting outline, in image pixels. */
export function blobHalfExtents(): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let i = 0; i < POINT_COUNT; i += 1) {
    const angle = (i / POINT_COUNT) * Math.PI * 2;
    const radius = restRadius(i);
    x = Math.max(x, Math.abs(Math.cos(angle) * radius));
    y = Math.max(y, Math.abs(Math.sin(angle) * radius));
  }
  return { x, y };
}

export function blobContains(imgX: number, imgY: number, fit: number, breath: number): boolean {
  const dx = imgX - REST_CENTER.x;
  const dy = imgY - REST_CENTER.y;
  const radius = Math.hypot(dx, dy);
  return radius <= radiusAt(Math.atan2(dy, dx)) * fit * breath + 1.5;
}

/** Keep the thumbnail registration on wide screens; fit the whole blob on a phone. */
export function blobFit(cssW: number, cssH: number): number {
  const cover = Math.max(cssW / IMAGE_W, cssH / IMAGE_H);
  const phone = cssW < 700;
  const maxW = cssW * (phone ? 0.9 : 0.96);
  const maxH = cssH * (phone ? 0.58 : 0.84);
  const fitW = maxW / (640 * cover);
  const fitH = maxH / (390 * cover);
  return Math.min(1, fitW, fitH);
}
