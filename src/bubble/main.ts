import "./style.css";
import { mountPartDebug, viewportSize } from "../gl-sim";
import { drawCard, layoutCard, type CardLayout } from "./card";
import { BubbleRenderer } from "./renderer";

const preview = new URLSearchParams(window.location.search).has("preview");
if (preview) document.body.classList.add("preview");

const canvasEl = document.querySelector<HTMLCanvasElement>("#scene");
const hit = document.querySelector<HTMLElement>("#card-hit");
const button = document.querySelector<HTMLButtonElement>("#touch");
const fallback = document.querySelector<HTMLElement>("#fallback");
const fallbackCount = document.querySelector<HTMLElement>("#fallback-count");
if (!canvasEl || !hit || !button || !fallback || !fallbackCount) throw new Error("ui");
const canvas = canvasEl;
const hitEl = hit;
const touchBtn = button;
const fallbackEl = fallback;
const fallbackCountEl = fallbackCount;

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reduced = motionQuery.matches;

const STEP = 1 / 60;
let renderer: BubbleRenderer | null = null;
let shaderStatus = "pending";
let layout: CardLayout = layoutCard(viewportSize().w, viewportSize().h);
let ripples = 42;
let cardCanvas = document.createElement("canvas");
let cardDirty = true;

let pointerX = -9999;
let pointerY = -9999;
let targetNear = 0;
let near = 0;
let pulse = 0;
let time = 0;
let accum = 0;
let last = 0;
let raf = 0;
let running = true;
let frames = 0;
let lastPointer = "none";
let touchDriven = false;
let fallbackPulse = 0;

function placeChrome(): void {
  const view = viewportSize();
  layout = layoutCard(view.w, view.h);
  hitEl.style.left = `${layout.x}px`;
  hitEl.style.top = `${layout.y}px`;
  hitEl.style.width = `${layout.w}px`;
  hitEl.style.height = `${layout.h}px`;
  touchBtn.style.left = `${layout.button.x}px`;
  touchBtn.style.top = `${layout.button.y}px`;
  touchBtn.style.width = `${layout.button.w}px`;
  touchBtn.style.height = `${layout.button.h}px`;
  fallbackEl.style.left = `${layout.x}px`;
  fallbackEl.style.top = `${layout.y}px`;
  fallbackEl.style.width = `${layout.w}px`;
  fallbackEl.style.height = `${layout.h}px`;
  cardDirty = true;
}

function paintCard(): void {
  if (!renderer) return;
  const dpr = renderer.dpr;
  const w = Math.max(1, Math.round(layout.w * dpr));
  const h = Math.max(1, Math.round(layout.h * dpr));
  if (cardCanvas.width !== w || cardCanvas.height !== h) {
    cardCanvas.width = w;
    cardCanvas.height = h;
  }
  const ctx = cardCanvas.getContext("2d");
  if (!ctx) return;
  drawCard(ctx, layout, dpr, ripples);
  renderer.uploadCard(cardCanvas);
  cardDirty = false;
}

function motionScale(): number {
  // Reduce Motion still drifts and still answers a touch. It does not freeze.
  return reduced ? 0.48 : 1;
}

function step(): void {
  time += STEP;
  near += (targetNear - near) * (reduced ? 0.12 : 0.18);
  pulse *= reduced ? 0.92 : 0.94;
  fallbackPulse *= 0.94;
  if (fallbackPulse < 0.02) fallbackEl.classList.remove("rippling");
}

function frame(now: number): void {
  if (!running) return;
  if (!last) last = now;
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  accum += dt;
  let guard = 0;
  while (accum >= STEP && guard < 5) {
    step();
    accum -= STEP;
    guard += 1;
  }
  const view = viewportSize();
  if (renderer) {
    renderer.resize(view.w, view.h);
    if (cardDirty) paintCard();
    renderer.draw(layout, pointerX, pointerY, near, time, motionScale(), pulse);
  }
  frames += 1;
  raf = requestAnimationFrame(frame);
}

function startLoop(): void {
  if (raf) cancelAnimationFrame(raf);
  running = true;
  last = 0;
  raf = requestAnimationFrame(frame);
}

function stopLoop(): void {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

function notePointer(kind: string, x: number, y: number, active: boolean): void {
  lastPointer = `${kind} ${Math.round(x)},${Math.round(y)}`;
  pointerX = x;
  pointerY = y;
  targetNear = active ? 1 : 0;
}

function rippleAt(kind: string, x: number, y: number): void {
  notePointer(kind, x, y, true);
  pulse = 1;
  fallbackPulse = 1;
  fallbackEl.classList.add("rippling");
}

function bump(): void {
  ripples += 1;
  pulse = 1;
  fallbackPulse = 1;
  fallbackEl.classList.add("rippling");
  cardDirty = true;
  fallbackCountEl.textContent = String(ripples);
}

function bindInput(): void {
  const onTouchStart = (event: TouchEvent): void => {
    if (event.cancelable) event.preventDefault();
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch) return;
    touchDriven = true;
    rippleAt("touchstart", touch.clientX, touch.clientY);
  };
  const onTouchMove = (event: TouchEvent): void => {
    if (event.cancelable) event.preventDefault();
    if (!touchDriven) return;
    const touch = event.changedTouches[0] ?? event.touches[0];
    if (!touch) return;
    notePointer("touchmove", touch.clientX, touch.clientY, true);
  };
  const onTouchEnd = (): void => {
    if (!touchDriven) return;
    touchDriven = false;
    lastPointer = "touchend";
    targetNear = reduced ? 0.45 : 0.2;
  };

  for (const target of [hitEl, canvas, fallbackEl]) {
    target.addEventListener("touchstart", onTouchStart, { passive: false });
    target.addEventListener("touchmove", onTouchMove, { passive: false });
    target.addEventListener("touchend", onTouchEnd);
    target.addEventListener("touchcancel", onTouchEnd);
  }

  hitEl.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch") return;
    rippleAt(event.pointerType || "pointerdown", event.clientX, event.clientY);
    try {
      hitEl.setPointerCapture(event.pointerId);
    } catch {
      // Safari can reject capture if the pointer is already gone.
    }
  });
  hitEl.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    notePointer(event.pointerType || "pointermove", event.clientX, event.clientY, true);
  });
  const endPointer = (event: PointerEvent): void => {
    if (event.pointerType === "touch" || touchDriven) return;
    lastPointer = `${event.pointerType || "pointer"} end`;
    targetNear = 0;
  };
  hitEl.addEventListener("pointerup", endPointer);
  hitEl.addEventListener("pointercancel", endPointer);
  hitEl.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (event.buttons !== 0) return;
    targetNear = 0;
  });

  window.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    const inside =
      event.clientX >= layout.x - 48 &&
      event.clientX <= layout.x + layout.w + 48 &&
      event.clientY >= layout.y - 48 &&
      event.clientY <= layout.y + layout.h + 48;
    if (inside) notePointer(event.pointerType || "pointermove", event.clientX, event.clientY, true);
    else if (targetNear > 0 && event.buttons === 0) targetNear = 0;
  });

  touchBtn.addEventListener("click", bump);
  touchBtn.addEventListener(
    "touchstart",
    (event) => {
      if (event.cancelable) event.preventDefault();
      const touch = event.changedTouches[0] ?? event.touches[0];
      if (!touch) return;
      rippleAt("touchstart", touch.clientX, touch.clientY);
      bump();
    },
    { passive: false },
  );
  fallbackEl.querySelector("button")?.addEventListener("click", bump);
}

async function boot(): Promise<void> {
  placeChrome();
  fallbackCountEl.textContent = String(ripples);
  if (!preview) bindInput();
  startLoop();
  mountPartDebug(() => ({
    webgl: renderer ? (renderer.webgl2 ? "webgl2" : "webgl1") : "none",
    shader: renderer ? renderer.shaderLog : shaderStatus,
    canvas: renderer ? renderer.canvasSize() : `${canvas.width}x${canvas.height}`,
    dpr: renderer ? String(renderer.dpr) : String(Math.min(2, window.devicePixelRatio || 1)),
    reducedMotion: reduced,
    fallback: !renderer,
    lastPointer,
    frames,
    highp: renderer ? `${renderer.highp ? "yes" : "no"} / ${renderer.shaderPrecision}` : "n/a",
  }));

  try {
    renderer = new BubbleRenderer(canvas);
    shaderStatus = renderer.shaderLog;
    const view = viewportSize();
    renderer.resize(view.w, view.h);
    paintCard();
  } catch (error) {
    shaderStatus = error instanceof Error ? error.message : String(error);
    console.warn("WebGL unavailable; showing the SVG edge fallback.", error);
    renderer = null;
    document.body.classList.add("fallback");
    canvas.style.display = "none";
  }

  try {
    await document.fonts.load('600 72px Inter');
    cardDirty = true;
  } catch {
    // The loop is already running with the fallback face.
  }
}

window.addEventListener("resize", () => {
  placeChrome();
  const view = viewportSize();
  renderer?.resize(view.w, view.h);
});
window.visualViewport?.addEventListener("resize", () => {
  placeChrome();
  const view = viewportSize();
  renderer?.resize(view.w, view.h);
});
window.addEventListener("orientationchange", () => {
  placeChrome();
});
window.addEventListener("pageshow", () => {
  startLoop();
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
motionQuery.addEventListener("change", (event) => {
  reduced = event.matches;
});

void boot();
