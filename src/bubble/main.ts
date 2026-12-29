import "./style.css";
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
let layout: CardLayout = layoutCard(window.innerWidth, window.innerHeight);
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

function placeChrome(): void {
  layout = layoutCard(window.innerWidth, window.innerHeight);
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

function step(): void {
  time += STEP;
  near += (targetNear - near) * (reduced ? 0.08 : 0.16);
  pulse *= reduced ? 0.9 : 0.94;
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
  if (renderer) {
    renderer.resize(window.innerWidth, window.innerHeight);
    if (cardDirty) paintCard();
    renderer.draw(layout, pointerX, pointerY, near, time, reduced ? 0.22 : 1, pulse);
  }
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

function setPointer(x: number, y: number, active: boolean): void {
  pointerX = x;
  pointerY = y;
  targetNear = active ? 1 : 0;
}

function bump(): void {
  ripples += 1;
  pulse = 1;
  cardDirty = true;
  fallbackCountEl.textContent = String(ripples);
}

if (!preview) {
  hitEl.addEventListener("pointermove", (event) => {
    setPointer(event.clientX, event.clientY, true);
  });
  hitEl.addEventListener("pointerdown", (event) => {
    setPointer(event.clientX, event.clientY, true);
    try {
      hitEl.setPointerCapture(event.pointerId);
    } catch {
      // Safari can reject capture if the pointer is already gone.
    }
  });
  hitEl.addEventListener("pointerleave", () => {
    targetNear = 0;
  });
  hitEl.addEventListener("pointerup", () => {
    targetNear = 0;
  });
  hitEl.addEventListener("pointercancel", () => {
    targetNear = 0;
  });
  window.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch") return;
    const inside =
      event.clientX >= layout.x - 36 &&
      event.clientX <= layout.x + layout.w + 36 &&
      event.clientY >= layout.y - 36 &&
      event.clientY <= layout.y + layout.h + 36;
    if (inside) setPointer(event.clientX, event.clientY, true);
    else if (targetNear > 0 && event.buttons === 0) targetNear = 0;
  });
  touchBtn.addEventListener("click", bump);
  fallbackEl.querySelector("button")?.addEventListener("click", bump);
}

async function boot(): Promise<void> {
  placeChrome();
  fallbackCountEl.textContent = String(ripples);
  try {
    renderer = new BubbleRenderer(canvas);
    await document.fonts.load('600 72px Inter');
    renderer.resize(window.innerWidth, window.innerHeight);
    paintCard();
  } catch (error) {
    console.warn("WebGL unavailable; showing the SVG edge fallback.", error);
    renderer = null;
    document.body.classList.add("fallback");
    canvas.style.display = "none";
  }
  startLoop();
}

window.addEventListener("resize", () => {
  placeChrome();
  renderer?.resize(window.innerWidth, window.innerHeight);
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopLoop();
  else startLoop();
});
motionQuery.addEventListener("change", (event) => {
  reduced = event.matches;
});

void boot();
