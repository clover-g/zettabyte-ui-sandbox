import "./style.css";
import { mountSimDebug } from "../gl-sim";
import { bindLiquidSurface, simRadiusFromCss } from "../liquid-surface";
import { LiquidRenderer } from "./renderer";

const DURATION = 204;
const preview = new URLSearchParams(window.location.search).has("preview");
if (preview) document.body.classList.add("preview");

const canvas = document.querySelector<HTMLCanvasElement>("#scene");
const panel = document.querySelector<HTMLElement>("#panel");
const playBtn = document.querySelector<HTMLButtonElement>("#play-btn");
const prevBtn = document.querySelector<HTMLButtonElement>("#prev-btn");
const nextBtn = document.querySelector<HTMLButtonElement>("#next-btn");
const clock = document.querySelector<HTMLElement>("#clock");
const progress = document.querySelector<HTMLElement>("#progress");
const progressFill = document.querySelector<HTMLElement>("#progress-fill");
const volume = document.querySelector<HTMLInputElement>("#volume");

if (!canvas || !panel || !playBtn || !prevBtn || !nextBtn || !clock || !progress || !progressFill || !volume) {
  throw new Error("ui");
}

const ui = {
  canvas,
  panel,
  playBtn,
  prevBtn,
  nextBtn,
  clock,
  progress,
  progressFill,
  volume,
};

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = motionQuery.matches;
let renderer: LiquidRenderer | null = null;
let playing = false;
let elapsed = 48;
let lastTick = performance.now();
let lastPointer: { x: number; y: number; t: number; uv: { x: number; y: number } } | null = null;
let travel = 0;
let nextRainAt = 0;
let introFired = false;
let raf = 0;
let running = true;

function formatTime(total: number): string {
  const clamped = Math.max(0, Math.min(DURATION, Math.floor(total)));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function syncPlayback(): void {
  ui.clock.textContent = formatTime(elapsed);
  const ratio = elapsed / DURATION;
  ui.progressFill.style.width = `${ratio * 100}%`;
  ui.progress.setAttribute("aria-valuenow", String(Math.floor(elapsed)));
  ui.progress.setAttribute(
    "aria-valuetext",
    `${Math.floor(elapsed / 60)}分${Math.floor(elapsed % 60)}秒 / 3分24秒`,
  );
  ui.playBtn.classList.toggle("is-playing", playing);
  ui.playBtn.setAttribute("aria-label", playing ? "一時停止" : "再生");
}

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
  const radius = Number.parseFloat(getComputedStyle(ui.panel).borderRadius) || 28;
  renderer.setStacked(window.innerWidth <= 820);
  renderer.setPanel(rect, radius);
}

function fireIntro(): void {
  if (introFired || reducedMotion || !renderer) return;
  introFired = true;
  dropAt({ x: 0.52, y: 0.5 }, 80.75, 0.28);
}

function scheduleRain(now: number): void {
  if (!playing || reducedMotion || !renderer) return;
  if (now < nextRainAt) return;
  dropAt(
    { x: 0.12 + Math.random() * 0.76, y: 0.12 + Math.random() * 0.76 },
    38 + Math.random() * 14.25,
    0.045 + Math.random() * 0.025,
  );
  nextRainAt = now + 500;
}

function tick(now: number): void {
  if (!running) return;
  const dt = Math.min(0.25, (now - lastTick) / 1000);
  lastTick = now;
  if (playing) {
    elapsed += dt;
    if (elapsed >= DURATION) elapsed = 0;
    syncPlayback();
  }
  scheduleRain(now);
  renderer?.frame();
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
  syncPlayback();
  document.body.classList.toggle("reduced-motion", reducedMotion);

  try {
    renderer = new LiquidRenderer(ui.canvas);
    renderer.setMotion(!reducedMotion);
    await renderer.loadBackground("/garden-water.jpg");
    layout();
    fireIntro();
    renderer.frame();
    mountSimDebug(() => renderer?.debugInfo() ?? null);
  } catch (error) {
    console.warn("WebGL を初期化できないため、CSS ガラスに切り替えます。", error);
    renderer = null;
    document.body.classList.add("fallback");
    ui.canvas.style.display = "none";
  }

  startLoop();
}

if (!preview) {
  const emitWake = (event: { clientX: number; clientY: number }): void => {
    const uv = panelUvFromEvent(event, Boolean(lastPointer));
    if (!uv) return;
    const now = performance.now();
    if (lastPointer) {
      const dx = event.clientX - lastPointer.x;
      const dy = event.clientY - lastPointer.y;
      const dist = Math.hypot(dx, dy);
      const dt = Math.max(8, now - lastPointer.t);
      const speed = dist / dt;
      const strength = Math.min(0.11, 0.042 + speed * 0.055);
      let emitAt = 14 - travel;
      travel += dist;
      while (emitAt <= dist + 0.001) {
        const t = dist > 0 ? Math.min(1, Math.max(0, emitAt / dist)) : 1;
        dropAt(
          {
            x: lastPointer.uv.x + (uv.x - lastPointer.uv.x) * t,
            y: lastPointer.uv.y + (uv.y - lastPointer.uv.y) * t,
          },
          66.5,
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
      dropAt(uv, 71.25, 0.12);
      travel = 0;
      lastPointer = { x: point.clientX, y: point.clientY, t: performance.now(), uv };
    },
    onUp: () => {
      lastPointer = null;
      travel = 0;
    },
  });

  ui.playBtn.addEventListener("click", () => {
    playing = !playing;
    if (playing) nextRainAt = performance.now() + 200;
    syncPlayback();
  });

  ui.prevBtn.addEventListener("click", () => {
    elapsed = 0;
    syncPlayback();
  });

  ui.nextBtn.addEventListener("click", () => {
    elapsed = 0;
    playing = true;
    nextRainAt = performance.now() + 200;
    syncPlayback();
  });

  ui.volume.addEventListener("input", () => {
    ui.volume.setAttribute("aria-valuetext", `音量 ${ui.volume.value}`);
  });
}

ui.volume.setAttribute("aria-valuetext", `音量 ${ui.volume.value}`);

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
