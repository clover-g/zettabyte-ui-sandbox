import "./style.css";
import { mountSimDebug } from "../gl-sim";
import { BlobRenderer } from "./renderer";
import { IMAGE_H, IMAGE_W, blobFit } from "./shape";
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
let raf = 0;
let running = true;
let dragging = false;
let activePointer: number | null = null;
let touchDriven = false;
let lastMove = 0;

function coverPoint(clientX: number, clientY: number): { x: number; y: number } {
  const scale = Math.max(window.innerWidth / IMAGE_W, window.innerHeight / IMAGE_H);
  const originX = (window.innerWidth - IMAGE_W * scale) * 0.5;
  const originY = (window.innerHeight - IMAGE_H * scale) * 0.5;
  return {
    x: (clientX - originX) / scale,
    y: (clientY - originY) / scale,
  };
}

function currentFit(): number {
  return blobFit(window.innerWidth, window.innerHeight);
}

function layout(): void {
  renderer?.resize(window.innerWidth, window.innerHeight);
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

function onDown(clientX: number, clientY: number): void {
  const p = toSimPoint(clientX, clientY);
  if (!sim.contains(p.x, p.y)) return;
  dragging = true;
  lastMove = performance.now();
  sim.beginDrag(p.x, p.y);
}

function onMove(clientX: number, clientY: number): void {
  if (!dragging) return;
  const now = performance.now();
  const p = toSimPoint(clientX, clientY);
  sim.moveDrag(p.x, p.y, (now - lastMove) / 1000);
  lastMove = now;
}

function onUp(): void {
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
    onDown(event.clientX, event.clientY);
  });

  canvas.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    onMove(event.clientX, event.clientY);
  });

  const endPointer = (event: PointerEvent): void => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    activePointer = null;
    onUp();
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
      onDown(touch.clientX, touch.clientY);
    },
    { passive: false },
  );
  canvas.addEventListener(
    "touchmove",
    (event) => {
      if (event.cancelable) event.preventDefault();
      if (!touchDriven) return;
      const touch = event.changedTouches[0] ?? event.touches[0];
      if (!touch) return;
      onMove(touch.clientX, touch.clientY);
    },
    { passive: false },
  );
  const endTouch = (): void => {
    if (!touchDriven) return;
    touchDriven = false;
    onUp();
  };
  canvas.addEventListener("touchend", endTouch);
  canvas.addEventListener("touchcancel", endTouch);
}

async function boot(): Promise<void> {
  document.body.classList.toggle("reduced-motion", reducedMotion);
  try {
    renderer = new BlobRenderer(canvas);
    await document.fonts.load('500 62px "Cormorant Garamond"');
    await renderer.loadGarden("/garden-blob.jpg");
    layout();
    renderer.draw(sim.snapshot());
    mountSimDebug(() => renderer?.debugInfo() ?? null);
  } catch (error) {
    console.warn("WebGL unavailable; showing the garden still.", error);
    renderer = null;
    document.body.classList.add("fallback");
    canvas.style.display = "none";
  }
  startLoop();
}

window.addEventListener("resize", layout);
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
