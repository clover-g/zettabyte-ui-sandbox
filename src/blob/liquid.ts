import "./style.css";
import { mountPartDebug, viewportSize } from "../gl-sim";
import { BlobRenderer } from "./renderer";
import {
  BREATH_MAX,
  GARDEN_FOCAL,
  GARDEN_URL,
  IMAGE_H,
  IMAGE_W,
  REST_CENTER,
  blobContains,
  blobFit,
  blobHalfExtents,
} from "./shape";

const preview = new URLSearchParams(window.location.search).has("preview");
if (preview) document.body.classList.add("preview");

const canvasEl = document.querySelector<HTMLCanvasElement>("#scene");
const hitEl = document.querySelector<HTMLElement>("#blob-hit");
if (!canvasEl || !hitEl) throw new Error("ui");
const canvas = canvasEl;
const hit = hitEl;

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = motionQuery.matches;

let renderer: BlobRenderer | null = null;
let shaderStatus = "pending";
let raf = 0;
let running = true;
let dragging = false;
let activePointer: number | null = null;
let touchDriven = false;
let frames = 0;
let lastPointer = "none";
let travel = 0;
let lastWake: { x: number; y: number; t: number; img: { x: number; y: number } } | null = null;
let introDropped = false;
const started = performance.now();

function coverPoint(clientX: number, clientY: number): { x: number; y: number } {
  const view = viewportSize();
  const scale = Math.max(view.w / IMAGE_W, view.h / IMAGE_H);
  const originX = (view.w - IMAGE_W * scale) * 0.5;
  const originY = (view.h - IMAGE_H * scale) * 0.5;
  return {
    x: (clientX - originX) / scale,
    y: (clientY - originY) / scale,
  };
}

function currentFit(): number {
  const view = viewportSize();
  return blobFit(view.w, view.h);
}

function breathAt(now: number): number {
  if (reducedMotion) return 1;
  const t = (now - started) / 1000;
  return 1 + Math.sin(t * 0.35) * BREATH_MAX;
}

function placeHit(): void {
  const view = viewportSize();
  const scale = Math.max(view.w / IMAGE_W, view.h / IMAGE_H);
  const originX = (view.w - IMAGE_W * scale) * 0.5;
  const originY = (view.h - IMAGE_H * scale) * 0.5;
  const fit = currentFit();
  const half = blobHalfExtents();
  const pad = 10;
  const w = (half.x * fit + pad) * 2 * scale;
  const h = (half.y * fit + pad) * 2 * scale;
  const cx = originX + REST_CENTER.x * scale;
  const cy = originY + REST_CENTER.y * scale;
  hit.style.left = `${cx - w * 0.5}px`;
  hit.style.top = `${cy - h * 0.5}px`;
  hit.style.width = `${w}px`;
  hit.style.height = `${h}px`;
}

function layout(): void {
  const view = viewportSize();
  renderer?.resize(view.w, view.h);
  renderer?.setFit(currentFit());
  placeHit();
}

function dropStrength(base: number): number {
  return reducedMotion ? base * 0.55 : base;
}

function emitDrop(img: { x: number; y: number }, strength: number): void {
  if (!renderer) return;
  if (!blobContains(img.x, img.y, currentFit(), breathAt(performance.now()))) return;
  renderer.enqueueDrop(img.x, img.y, dropStrength(strength));
}

function tick(now: number): void {
  if (!running) return;
  if (renderer) {
    renderer.setFit(currentFit());
    renderer.setBreath(breathAt(now));
    renderer.frame();
  }
  frames += 1;
  raf = requestAnimationFrame(tick);
}

function startLoop(): void {
  if (raf) cancelAnimationFrame(raf);
  running = true;
  raf = requestAnimationFrame(tick);
}

function stopLoop(): void {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function onDown(clientX: number, clientY: number, kind: string): void {
  lastPointer = `${kind} ${Math.round(clientX)},${Math.round(clientY)}`;
  const img = coverPoint(clientX, clientY);
  renderer?.setPointer(img.x, img.y, true);
  if (!blobContains(img.x, img.y, currentFit(), breathAt(performance.now()))) {
    dragging = false;
    return;
  }
  dragging = true;
  travel = 0;
  emitDrop(img, 0.62);
  lastWake = { x: clientX, y: clientY, t: performance.now(), img };
}

function onMove(clientX: number, clientY: number, kind: string): void {
  lastPointer = `${kind} ${Math.round(clientX)},${Math.round(clientY)}`;
  const img = coverPoint(clientX, clientY);
  renderer?.setPointer(img.x, img.y, dragging);
  if (!dragging || !lastWake || !renderer) return;
  const now = performance.now();
  const dx = clientX - lastWake.x;
  const dy = clientY - lastWake.y;
  const dist = Math.hypot(dx, dy);
  const dt = Math.max(8, now - lastWake.t);
  const speed = dist / dt;
  const strength = Math.min(0.12, 0.03 + speed * 0.04);
  const spacing = 9.375;
  let emitAt = spacing - travel;
  travel += dist;
  while (emitAt <= dist + 0.001) {
    const t = dist > 0 ? Math.min(1, Math.max(0, emitAt / dist)) : 1;
    emitDrop(
      {
        x: lastWake.img.x + (img.x - lastWake.img.x) * t,
        y: lastWake.img.y + (img.y - lastWake.img.y) * t,
      },
      strength,
    );
    emitAt += spacing;
  }
  travel %= spacing;
  lastWake = { x: clientX, y: clientY, t: now, img };
}

function onUp(kind: string): void {
  lastPointer = kind;
  dragging = false;
  lastWake = null;
  travel = 0;
  renderer?.setPointer(REST_CENTER.x, REST_CENTER.y, false);
}

function capture(pointerId: number): void {
  try {
    hit.setPointerCapture(pointerId);
  } catch {
    // Safari can reject capture if the pointer is already gone.
  }
}

if (!preview) {
  hit.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    capture(event.pointerId);
    if (event.pointerType === "touch") return;
    activePointer = event.pointerId;
    onDown(event.clientX, event.clientY, event.pointerType || "pointerdown");
  });

  hit.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    if (!dragging && activePointer === null) return;
    onMove(event.clientX, event.clientY, event.pointerType || "pointermove");
  });

  const endPointer = (event: PointerEvent): void => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    if (hit.hasPointerCapture(event.pointerId)) hit.releasePointerCapture(event.pointerId);
    activePointer = null;
    onUp(`${event.pointerType || "pointer"} end`);
  };
  hit.addEventListener("pointerup", endPointer);
  hit.addEventListener("pointercancel", endPointer);

  hit.addEventListener(
    "touchstart",
    (event) => {
      const touch = event.changedTouches[0] ?? event.touches[0];
      if (!touch) return;
      const img = coverPoint(touch.clientX, touch.clientY);
      if (!blobContains(img.x, img.y, currentFit(), breathAt(performance.now()))) return;
      if (event.cancelable) event.preventDefault();
      touchDriven = true;
      onDown(touch.clientX, touch.clientY, "touchstart");
    },
    { passive: false },
  );
  const moveTouch = (event: TouchEvent): void => {
    if (!touchDriven) return;
    if (event.cancelable) event.preventDefault();
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch) return;
    onMove(touch.clientX, touch.clientY, "touchmove");
  };
  hit.addEventListener("touchmove", moveTouch, { passive: false });
  window.addEventListener("touchmove", moveTouch, { passive: false });
  const endTouch = (): void => {
    if (!touchDriven) return;
    touchDriven = false;
    onUp("touchend");
  };
  hit.addEventListener("touchend", endTouch);
  hit.addEventListener("touchcancel", endTouch);
  window.addEventListener("touchend", endTouch);
  window.addEventListener("touchcancel", endTouch);
}

async function boot(): Promise<void> {
  document.body.classList.toggle("reduced-motion", reducedMotion);
  const fallback = document.querySelector<HTMLElement>(".photo-fallback");
  if (fallback) {
    fallback.style.backgroundImage = `url("${GARDEN_URL}")`;
    fallback.style.backgroundPosition = `${GARDEN_FOCAL.x * 100}% ${GARDEN_FOCAL.y * 100}%`;
  }
  placeHit();
  startLoop();
  mountPartDebug(() => {
    const view = viewportSize();
    return {
      webgl: renderer ? (renderer.debugInfo().webgl2 ? "webgl2" : "webgl1") : "none",
      shader: renderer ? renderer.shaderLog : shaderStatus,
      canvas: renderer ? renderer.debugInfo().canvas : `${canvas.width}x${canvas.height} css ${view.w}x${view.h}`,
      dpr: renderer ? renderer.debugInfo().dpr : String(Math.min(2, window.devicePixelRatio || 1)),
      reducedMotion,
      fallback: !renderer,
      lastPointer,
      frames,
      highp: renderer ? `${renderer.debugInfo().highp ? "yes" : "no"} / ${renderer.shaderPrecision}` : "n/a",
    };
  });
  try {
    renderer = new BlobRenderer(canvas);
    renderer.setMotion(!reducedMotion);
    shaderStatus = renderer.shaderLog;
    layout();
    await renderer.loadGarden(GARDEN_URL);
    layout();
    if (!introDropped && !reducedMotion) {
      introDropped = true;
      renderer.enqueueDrop(REST_CENTER.x + 36, REST_CENTER.y - 18, 0.4);
    }
    renderer.frame();
  } catch (error) {
    shaderStatus = error instanceof Error ? error.message : String(error);
    console.warn("WebGL unavailable; showing the garden still.", error);
    renderer = null;
    document.body.classList.add("fallback");
    canvas.style.display = "none";
  }
  try {
    await document.fonts.load('500 62px "Cormorant Garamond"');
    renderer?.redrawText();
  } catch {
    // The loop is already running with the fallback face.
  }
}

window.addEventListener("resize", layout);
window.visualViewport?.addEventListener("resize", layout);
window.addEventListener("orientationchange", layout);
window.addEventListener("pageshow", () => {
  startLoop();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
motionQuery.addEventListener("change", (event) => {
  reducedMotion = event.matches;
  renderer?.setMotion(!reducedMotion);
  document.body.classList.toggle("reduced-motion", reducedMotion);
});

void boot();
