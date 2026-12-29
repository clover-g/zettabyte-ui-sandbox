import { IMAGE_H, IMAGE_W, POINT_COUNT, REST_CENTER, restRadius } from "./shape";

const TAU = Math.PI * 2;
const STEP = 1 / 120;

type Point = {
  x: number;
  y: number;
  vx: number;
  vy: number;
};

export type BlobSnapshot = {
  cx: number;
  cy: number;
  radii: Float32Array;
};

export class BlobSim {
  readonly radii = new Float32Array(POINT_COUNT);
  private points: Point[] = [];
  private cx = REST_CENTER.x;
  private cy = REST_CENTER.y;
  private cvx = 0;
  private cvy = 0;
  private homeX = REST_CENTER.x;
  private homeY = REST_CENTER.y;
  private time = 0;
  private accum = 0;
  private last = 0;
  private reduced = false;
  private dragging = false;
  private grabX = 0;
  private grabY = 0;
  private pointerX = 0;
  private pointerY = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private pointerVx = 0;
  private pointerVy = 0;

  constructor() {
    this.reset();
  }

  setReduced(reduced: boolean): void {
    this.reduced = reduced;
  }

  reset(): void {
    this.points = [];
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const a = (i / POINT_COUNT) * TAU;
      const r = restRadius(i);
      this.points.push({
        x: REST_CENTER.x + Math.cos(a) * r,
        y: REST_CENTER.y + Math.sin(a) * r,
        vx: 0,
        vy: 0,
      });
    }
    this.cx = REST_CENTER.x;
    this.cy = REST_CENTER.y;
    this.cvx = 0;
    this.cvy = 0;
    this.homeX = REST_CENTER.x;
    this.homeY = REST_CENTER.y;
    this.dragging = false;
    this.rebuildRadii();
  }

  contains(x: number, y: number): boolean {
    const dx = x - this.cx;
    const dy = y - this.cy;
    const r = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    return r <= this.radiusAt(ang) + 8;
  }

  poke(x: number, y: number, strength = 1): void {
    const gain = (this.reduced ? 0.32 : 1) * strength;
    const dx = x - this.cx;
    const dy = y - this.cy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dx / len;
    const ny = dy / len;
    this.cvx += nx * 46 * gain;
    this.cvy += ny * 46 * gain;
    const hit = Math.atan2(dy, dx);
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const p = this.points[i];
      if (!p) continue;
      const ang = Math.atan2(p.y - this.cy, p.x - this.cx);
      let d = ang - hit;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      const fall = Math.exp(-(d * d) / 0.42);
      const squash = Math.cos(d);
      p.vx += (-nx * 220 * fall + Math.cos(ang) * squash * 40 * fall) * gain;
      p.vy += (-ny * 220 * fall + Math.sin(ang) * squash * 40 * fall) * gain;
    }
  }

  beginDrag(x: number, y: number): void {
    this.dragging = true;
    this.grabX = x;
    this.grabY = y;
    this.pointerX = x;
    this.pointerY = y;
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.pointerVx = 0;
    this.pointerVy = 0;
    this.poke(x, y, 0.55);
  }

  moveDrag(x: number, y: number, dt: number): void {
    if (!this.dragging) return;
    const safeDt = Math.max(dt, 1 / 240);
    this.pointerVx = (x - this.lastPointerX) / safeDt;
    this.pointerVy = (y - this.lastPointerY) / safeDt;
    this.lastPointerX = x;
    this.lastPointerY = y;
    this.pointerX = x;
    this.pointerY = y;
  }

  endDrag(): void {
    if (!this.dragging) return;
    this.dragging = false;
    const gain = this.reduced ? 0.28 : 1;
    const flickX = clamp(this.pointerVx, -1400, 1400);
    const flickY = clamp(this.pointerVy, -1400, 1400);
    this.cvx += flickX * 0.18 * gain;
    this.cvy += flickY * 0.18 * gain;
    const hit = Math.atan2(this.pointerY - this.cy, this.pointerX - this.cx);
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const p = this.points[i];
      if (!p) continue;
      const ang = Math.atan2(p.y - this.cy, p.x - this.cx);
      let d = ang - hit;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      const fall = Math.exp(-(d * d) / 0.55);
      p.vx += flickX * 0.12 * fall * gain;
      p.vy += flickY * 0.12 * fall * gain;
    }
  }

  /** Advance with a fixed step. Returns how many sim steps ran. */
  advance(now: number): number {
    if (this.last === 0) {
      this.last = now;
      return 0;
    }
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.accum += dt;
    let steps = 0;
    while (this.accum >= STEP && steps < 4) {
      this.step(STEP);
      this.accum -= STEP;
      steps += 1;
    }
    if (this.accum > STEP) this.accum = 0;
    this.rebuildRadii();
    return steps;
  }

  snapshot(): BlobSnapshot {
    return { cx: this.cx, cy: this.cy, radii: this.radii };
  }

  private step(dt: number): void {
    this.time += dt;
    const idle = this.reduced ? 0.22 : 1;
    const breath = 1 + Math.sin(this.time * 0.55) * 0.012 * idle;
    const driftX = Math.sin(this.time * 0.23) * 7.5 * idle;
    const driftY = Math.cos(this.time * 0.19) * 5.2 * idle;
    let targetX = this.homeX + driftX;
    let targetY = this.homeY + driftY;

    if (this.dragging) {
      const pullX = this.pointerX - this.grabX;
      const pullY = this.pointerY - this.grabY;
      const pull = Math.hypot(pullX, pullY);
      const limit = this.reduced ? 32 : 108;
      const resisted = pull < 1 ? 0 : (limit * Math.tanh(pull / limit)) / pull;
      targetX = this.homeX + driftX * 0.25 + pullX * resisted;
      targetY = this.homeY + driftY * 0.25 + pullY * resisted;
    }

    const homeK = this.dragging ? 38 : 16;
    const homeD = this.dragging ? 9.5 : 5.4;
    this.cvx += (targetX - this.cx) * homeK * dt;
    this.cvy += (targetY - this.cy) * homeK * dt;
    this.cvx *= Math.exp(-homeD * dt);
    this.cvy *= Math.exp(-homeD * dt);
    this.cx += this.cvx * dt;
    this.cy += this.cvy * dt;
    this.cx = clamp(this.cx, 220, IMAGE_W - 220);
    this.cy = clamp(this.cy, 150, IMAGE_H - 140);

    const neighborK = 86;
    const shapeK = this.reduced ? 36 : 32;
    const damp = this.reduced ? 7.2 : 3.15;

    const ax = new Float32Array(POINT_COUNT);
    const ay = new Float32Array(POINT_COUNT);

    for (let i = 0; i < POINT_COUNT; i += 1) {
      const p = this.points[i];
      const prev = this.points[(i + POINT_COUNT - 1) % POINT_COUNT];
      const next = this.points[(i + 1) % POINT_COUNT];
      if (!p || !prev || !next) continue;
      const restPrev = restSpan(i - 1, i) * breath;
      const restNext = restSpan(i, i + 1) * breath;
      addSpring(p, prev, restPrev, neighborK, ax, ay, i);
      addSpring(p, next, restNext, neighborK, ax, ay, i);

      const a = (i / POINT_COUNT) * TAU;
      const wobble =
        Math.sin(this.time * 0.7 + a * 2) * 1.6 * idle + Math.sin(this.time * 1.15 - a * 3) * 0.7 * idle;
      const restR = restRadius(i) * breath + wobble;
      const rx = this.cx + Math.cos(a) * restR;
      const ry = this.cy + Math.sin(a) * restR;
      ax[i] += (rx - p.x) * shapeK;
      ay[i] += (ry - p.y) * shapeK;
    }

    if (this.dragging) {
      const hit = Math.atan2(this.pointerY - this.cy, this.pointerX - this.cx);
      const dent = this.reduced ? 22 : 72;
      for (let i = 0; i < POINT_COUNT; i += 1) {
        const p = this.points[i];
        if (!p) continue;
        const ang = Math.atan2(p.y - this.cy, p.x - this.cx);
        let d = ang - hit;
        while (d > Math.PI) d -= TAU;
        while (d < -Math.PI) d += TAU;
        const fall = Math.exp(-(d * d) / 0.28);
        const pullX = this.pointerX - this.grabX;
        const pullY = this.pointerY - this.grabY;
        ax[i] += pullX * 0.55 * fall;
        ay[i] += pullY * 0.55 * fall;
        ax[i] += Math.cos(ang) * dent * fall * 0.15;
        ay[i] += Math.sin(ang) * dent * fall * 0.15;
      }
    }

    // Keep area near the resting area so the blob stays a body of water.
    let area = 0;
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const p = this.points[i];
      const n = this.points[(i + 1) % POINT_COUNT];
      if (!p || !n) continue;
      area += p.x * n.y - n.x * p.y;
    }
    area *= 0.5;
    const restArea = restingArea() * breath * breath;
    const pressure = clamp((restArea - area) * 0.00042, -1.8, 1.8);

    for (let i = 0; i < POINT_COUNT; i += 1) {
      const p = this.points[i];
      if (!p) continue;
      const dx = p.x - this.cx;
      const dy = p.y - this.cy;
      const len = Math.hypot(dx, dy) || 1;
      p.vx += (ax[i] + (dx / len) * pressure * 80) * dt;
      p.vy += (ay[i] + (dy / len) * pressure * 80) * dt;
      p.vx *= Math.exp(-damp * dt);
      p.vy *= Math.exp(-damp * dt);
      p.vx = clamp(p.vx, -900, 900);
      p.vy = clamp(p.vy, -900, 900);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // Recenter points on the simulated center so translation and wobble stay separate.
    let mx = 0;
    let my = 0;
    for (const p of this.points) {
      mx += p.x;
      my += p.y;
    }
    mx /= POINT_COUNT;
    my /= POINT_COUNT;
    const ox = this.cx - mx;
    const oy = this.cy - my;
    for (const p of this.points) {
      p.x += ox;
      p.y += oy;
      const dx = p.x - this.cx;
      const dy = p.y - this.cy;
      const r = Math.hypot(dx, dy);
      const minR = 70;
      const maxR = 430;
      if (r < minR || r > maxR) {
        const s = clamp(r, minR, maxR) / (r || 1);
        p.x = this.cx + dx * s;
        p.y = this.cy + dy * s;
      }
    }
  }

  private rebuildRadii(): void {
    for (let i = 0; i < POINT_COUNT; i += 1) {
      const a = (i / POINT_COUNT) * TAU;
      this.radii[i] = rayRadius(this.points, this.cx, this.cy, a);
    }
  }

  private radiusAt(ang: number): number {
    let t = ang / TAU;
    t = t - Math.floor(t);
    const x = t * POINT_COUNT;
    const i0 = Math.floor(x) % POINT_COUNT;
    const i1 = (i0 + 1) % POINT_COUNT;
    const f = x - Math.floor(x);
    const r0 = this.radii[i0] ?? 0;
    const r1 = this.radii[i1] ?? 0;
    return r0 + (r1 - r0) * f;
  }
}

function restSpan(i: number, j: number): number {
  const a0 = (((i % POINT_COUNT) + POINT_COUNT) % POINT_COUNT) / POINT_COUNT * TAU;
  const a1 = (((j % POINT_COUNT) + POINT_COUNT) % POINT_COUNT) / POINT_COUNT * TAU;
  const r0 = restRadius(i);
  const r1 = restRadius(j);
  const x0 = Math.cos(a0) * r0;
  const y0 = Math.sin(a0) * r0;
  const x1 = Math.cos(a1) * r1;
  const y1 = Math.sin(a1) * r1;
  return Math.hypot(x1 - x0, y1 - y0);
}

function restingArea(): number {
  let area = 0;
  for (let i = 0; i < POINT_COUNT; i += 1) {
    const a0 = (i / POINT_COUNT) * TAU;
    const a1 = ((i + 1) / POINT_COUNT) * TAU;
    const r0 = restRadius(i);
    const r1 = restRadius(i + 1);
    const x0 = Math.cos(a0) * r0;
    const y0 = Math.sin(a0) * r0;
    const x1 = Math.cos(a1) * r1;
    const y1 = Math.sin(a1) * r1;
    area += x0 * y1 - x1 * y0;
  }
  return Math.abs(area) * 0.5;
}

function addSpring(
  p: Point,
  other: Point,
  rest: number,
  k: number,
  ax: Float32Array,
  ay: Float32Array,
  i: number,
): void {
  const dx = other.x - p.x;
  const dy = other.y - p.y;
  const dist = Math.hypot(dx, dy) || 1;
  const f = (dist - rest) * k;
  ax[i] += (dx / dist) * f;
  ay[i] += (dy / dist) * f;
}

function rayRadius(points: Point[], cx: number, cy: number, ang: number): number {
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  let best = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    if (!a || !b) continue;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-5) continue;
    const sx = a.x - cx;
    const sy = a.y - cy;
    const t = (sx * ey - sy * ex) / den;
    const u = (sx * dy - sy * dx) / den;
    if (t > best && u >= -0.02 && u <= 1.02) best = t;
  }
  return best > 1 ? best : 180;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
