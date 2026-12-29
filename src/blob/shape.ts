/** Resting outline traced from the site thumbnail, in og.jpg pixels (1200×630). */
export const IMAGE_W = 1200;
export const IMAGE_H = 630;
export const POINT_COUNT = 64;
export const REST_CENTER = { x: 600, y: 302 };

/** Clean Pixabay garden plate. Focal point keeps the stone and raked rings in frame. */
export const GARDEN_URL = "/garden-replica.jpg";
export const GARDEN_FOCAL = { x: 0.64, y: 0.4 };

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
