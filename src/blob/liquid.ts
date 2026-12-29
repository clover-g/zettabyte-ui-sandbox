import "./style.css";
import { mountPartDebug, viewportSize } from "../gl-sim";
import { BlobRenderer } from "./renderer";
import { GARDEN_FOCAL, GARDEN_URL, IMAGE_H, IMAGE_W, blobFit } from "./shape";
import { BlobSim } from "./sim";

const preview = new URLSearchParams(window.location.search).has("preview");
if (preview) document.body.classList.add("preview");

const canvasEl = document.querySelector<HTMLCanvasElement>("#scene");
if (!canvasEl) throw new Error("ui");
const canvas = canvasEl;

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = motionQuery.matches;
const sim = new BlobSim();
sim.setReduced(reducedMotion);

let renderer: BlobRenderer | null = null;
let shaderStatus = "pending";
let raf = 0;
let running = true;
let dragging = false;
let activePointer: number | null = null;
let touchDriven = false;
let lastMove = 0;
let frames = 0;
let lastPointer = "none";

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

function layout(): void {
  const view = viewportSize();
  renderer?.resize(view.w, view.h);
  renderer?.setFit(currentFit());
}

function toSimPoint(clientX: number, clientY: number): { x: number; y: number } {
  const img = coverPoint(clientX, clientY);
  const fit = currentFit();
  const snap = sim.snapshot();
  return {
    x: snap.cx + (img.x - snap.cx) / fit,
    y: snap.cy + (img.y - snap.cy) / fit,
  };
}

function tick(now: number): void {
  if (!running) return;
  sim.advance(now);
  renderer?.setFit(currentFit());
  renderer?.draw(sim.snapshot());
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
  const p = toSimPoint(clientX, clientY);
  if (!sim.contains(p.x, p.y)) {
    sim.poke(p.x, p.y, 0.7);
    return;
  }
  dragging = true;
  lastMove = performance.now();
  sim.beginDrag(p.x, p.y);
}

function onMove(clientX: number, clientY: number, kind: string): void {
  lastPointer = `${kind} ${Math.round(clientX)},${Math.round(clientY)}`;
  if (!dragging) return;
  const now = performance.now();
  const p = toSimPoint(clientX, clientY);
  sim.moveDrag(p.x, p.y, (now - lastMove) / 1000);
  lastMove = now;
}

function onUp(kind: string): void {
  lastPointer = kind;
  if (!dragging) return;
  dragging = false;
  sim.endDrag();
}

function capture(pointerId: number): void {
  try {
    canvas.setPointerCapture(pointerId);
  } catch {
    // Safari can reject capture if the pointer is already gone.
  }
}

if (!preview) {
  canvas.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    capture(event.pointerId);
    if (event.pointerType === "touch") return;
    activePointer = event.pointerId;
    onDown(event.clientX, event.clientY, event.pointerType || "pointerdown");
  });

  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    onMove(event.clientX, event.clientY, event.pointerType || "pointermove");
  });

  const endPointer = (event: PointerEvent): void => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    activePointer = null;
    onUp(`${event.pointerType || "pointer"} end`);
  };
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);

  canvas.addEventListener(
    "touchstart",
    (event) => {
      if (event.cancelable) event.preventDefault();
      const touch = event.changedTouches[0] ?? event.touches[0];
      if (!touch) return;
      touchDriven = true;
      onDown(touch.clientX, touch.clientY, "touchstart");
    },
    { passive: false },
  );
  const moveTouch = (event: TouchEvent): void => {
    if (event.cancelable) event.preventDefault();
    if (!touchDriven) return;
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch) return;
    onMove(touch.clientX, touch.clientY, "touchmove");
  };
  canvas.addEventListener("touchmove", moveTouch, { passive: false });
  window.addEventListener("touchmove", moveTouch, { passive: false });
  const endTouch = (): void => {
    if (!touchDriven) return;
    touchDriven = false;
    onUp("touchend");
  };
  canvas.addEventListener("touchend", endTouch);
  canvas.addEventListener("touchcancel", endTouch);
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
    shaderStatus = renderer.shaderLog;
    layout();
    await renderer.loadGarden(GARDEN_URL);
    layout();
    renderer.draw(sim.snapshot());
  } catch (error) {
    shaderStatus = error instanceof Error ? error.message : String(error);
    console.warn("WebGL unavailable; showing the garden still.", error);
    renderer = null;
    document.body.classList.add("fallback");
    canvas.style.display = "none";
  }
  try {
    await document.fonts.load('500 62px "Cormorant Garamond"');
    renderer?.draw(sim.snapshot());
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
  sim.setReduced(reducedMotion);
  document.body.classList.toggle("reduced-motion", reducedMotion);
});

void boot();
