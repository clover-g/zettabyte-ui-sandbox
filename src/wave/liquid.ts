import "./style.css";
import { mountSimDebug } from "../gl-sim";
import { bindLiquidSurface, simRadiusFromCss } from "../liquid-surface";
import { LiquidRenderer } from "./renderer";

const preview = new URLSearchParams(window.location.search).has("preview");
if (preview) document.body.classList.add("preview");

const canvas = document.querySelector<HTMLCanvasElement>("#scene");
const panel = document.querySelector<HTMLElement>("#panel");

if (!canvas || !panel) {
  throw new Error("ui");
}

const ui = { canvas, panel };

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = motionQuery.matches;
let renderer: LiquidRenderer | null = null;
let lastPointer: { x: number; y: number; t: number; uv: { x: number; y: number } } | null = null;
let travel = 0;
let introFired = false;
let warmFrames = 0;
let lastTick = performance.now();
let raf = 0;
let running = true;

function panelUvFromEvent(
  event: { clientX: number; clientY: number },
  clamp = false,
): { x: number; y: number } | null {
  const rect = ui.panel.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  let x = (event.clientX - rect.left) / rect.width;
  let y = 1 - (event.clientY - rect.top) / rect.height;
  if (clamp) {
    x = Math.min(1, Math.max(0, x));
    y = Math.min(1, Math.max(0, y));
    return { x, y };
  }
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x, y };
}

function dropAt(uv: { x: number; y: number }, radiusCss: number, strength: number): void {
  if (!renderer || reducedMotion) return;
  const radius = simRadiusFromCss(ui.panel, renderer.simSize(), radiusCss);
  renderer.enqueueDrop({ x: uv.x, y: uv.y, radius, strength });
}

function layout(): void {
  if (!renderer) return;
  renderer.resize(window.innerWidth, window.innerHeight);
  const rect = ui.panel.getBoundingClientRect();
  const radius = Number.parseFloat(getComputedStyle(ui.panel).borderRadius) || 18;
  renderer.setStacked(window.innerWidth <= 360);
  renderer.setPanel(rect, radius);
}

function fireIntro(): void {
  if (introFired || reducedMotion || !renderer) return;
  introFired = true;
  dropAt({ x: 0.56, y: 0.48 }, 84.375, 0.26);
}

function tick(now: number): void {
  if (!running) return;
  const frameMs = now - lastTick;
  lastTick = now;
  warmFrames += 1;
  const renderStart = performance.now();
  renderer?.frame();
  const renderMs = performance.now() - renderStart;
  if (warmFrames > 90) renderer?.noteFrame(Math.max(frameMs, renderMs));
  raf = requestAnimationFrame(tick);
}

function startLoop(): void {
  if (raf) cancelAnimationFrame(raf);
  lastTick = performance.now();
  running = true;
  raf = requestAnimationFrame(tick);
}

function stopLoop(): void {
  running = false;
  if (raf) cancelAnimationFrame(raf);
  raf = 0;
}

async function boot(): Promise<void> {
  document.body.classList.toggle("reduced-motion", reducedMotion);

  try {
    renderer = new LiquidRenderer(ui.canvas);
    renderer.setMotion(!reducedMotion);
    await renderer.loadBackground("/garden-replica.jpg");
    layout();
    fireIntro();
    renderer.frame();
    mountSimDebug(() => renderer?.debugInfo() ?? null);
  } catch (error) {
    console.warn("WebGL unavailable; switching to CSS glass.", error);
    renderer = null;
    document.body.classList.add("fallback");
    ui.canvas.style.display = "none";
  }

  startLoop();
}

if (!preview) {
  const emitWake = (event: { clientX: number; clientY: number }): void => {
    const uv = panelUvFromEvent(event, Boolean(lastPointer));
    if (!uv || !renderer) return;
    renderer.setPointer(uv.x, uv.y);
    const now = performance.now();
    if (lastPointer) {
      const dx = event.clientX - lastPointer.x;
      const dy = event.clientY - lastPointer.y;
      const dist = Math.hypot(dx, dy);
      const dt = Math.max(8, now - lastPointer.t);
      const speed = dist / dt;
      const strength = Math.min(0.07, 0.028 + speed * 0.03);
      let emitAt = 14 - travel;
      travel += dist;
      while (emitAt <= dist + 0.001) {
        const t = dist > 0 ? Math.min(1, Math.max(0, emitAt / dist)) : 1;
        dropAt(
          {
            x: lastPointer.uv.x + (uv.x - lastPointer.uv.x) * t,
            y: lastPointer.uv.y + (uv.y - lastPointer.uv.y) * t,
          },
          70.3125,
          strength,
        );
        emitAt += 14;
      }
      travel %= 14;
    }
    lastPointer = { x: event.clientX, y: event.clientY, t: now, uv };
  };

  bindLiquidSurface(ui.panel, {
    onMove: (point) => {
      emitWake(point);
    },
    onDown: (point) => {
      const uv = panelUvFromEvent(point);
      if (!uv) return;
      renderer?.setPointer(uv.x, uv.y);
      renderer?.setTouching(true);
      dropAt(uv, 79.6875, 0.09);
      travel = 0;
      lastPointer = { x: point.clientX, y: point.clientY, t: performance.now(), uv };
    },
    onUp: () => {
      lastPointer = null;
      travel = 0;
      renderer?.setTouching(false);
    },
  });
}

window.addEventListener("resize", () => {
  layout();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopLoop();
  else startLoop();
});

motionQuery.addEventListener("change", (event) => {
  reducedMotion = event.matches;
  renderer?.setMotion(!reducedMotion);
  if (reducedMotion) renderer?.clearRipples();
  document.body.classList.toggle("reduced-motion", reducedMotion);
});

void boot();
