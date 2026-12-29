import "./style.css";
import { mountSimDebug } from "./gl-sim";
import { bindLiquidSurface } from "./liquid-surface";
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
const elapsedEl = document.querySelector<HTMLElement>("#elapsed");
const remainEl = document.querySelector<HTMLElement>("#remain");
const progress = document.querySelector<HTMLElement>("#progress");
const progressFill = document.querySelector<HTMLElement>("#progress-fill");
const volume = document.querySelector<HTMLInputElement>("#volume");
const volumeLabel = document.querySelector<HTMLElement>("#volume-label");

if (
  !canvas ||
  !panel ||
  !playBtn ||
  !prevBtn ||
  !nextBtn ||
  !clock ||
  !elapsedEl ||
  !remainEl ||
  !progress ||
  !progressFill ||
  !volume ||
  !volumeLabel
) {
  throw new Error("ui");
}

const ui = {
  canvas,
  panel,
  playBtn,
  prevBtn,
  nextBtn,
  clock,
  elapsedEl,
  remainEl,
  progress,
  progressFill,
  volume,
  volumeLabel,
};

const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = motionQuery.matches;
let renderer: LiquidRenderer | null = null;
let playing = false;
let elapsed = 48;
let lastTick = performance.now();
let lastPointer: { x: number; y: number; t: number; uv: { x: number; y: number } } | null = null;
let travel = 0;
let warmFrames = 0;
let raf = 0;
let running = true;
let tiltX = 0.62;
let tiltY = 0.58;

function formatTime(total: number): string {
  const clamped = Math.max(0, Math.min(DURATION, Math.floor(total)));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function formatRemain(total: number): string {
  const left = Math.max(0, DURATION - Math.floor(total));
  return `-${formatTime(left)}`;
}

function syncPlayback(): void {
  const shown = formatTime(elapsed);
  ui.clock.textContent = shown;
  ui.elapsedEl.textContent = shown;
  ui.remainEl.textContent = formatRemain(elapsed);
  const ratio = elapsed / DURATION;
  ui.progressFill.style.width = `${ratio * 100}%`;
  ui.progress.setAttribute("aria-valuenow", String(Math.floor(elapsed)));
  ui.progress.setAttribute("aria-valuetext", `${shown} of ${formatTime(DURATION)}`);
  ui.playBtn.classList.toggle("is-playing", playing);
  ui.playBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
}

function syncVolume(): void {
  ui.volumeLabel.textContent = `Volume ${ui.volume.value}%`;
  ui.volume.setAttribute("aria-valuetext", `Volume ${ui.volume.value}%`);
  ui.volume.style.setProperty("--vol", `${ui.volume.value}%`);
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

function dropAt(uv: { x: number; y: number }, strength: number): void {
  if (!renderer || reducedMotion) return;
  renderer.enqueueDrop({ x: uv.x, y: uv.y, strength });
}

function layout(): void {
  if (!renderer) return;
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.resize(width, height);
  const rect = ui.panel.getBoundingClientRect();
  const radius = Number.parseFloat(getComputedStyle(ui.panel).borderRadius) || 18;
  renderer.setStacked(window.innerWidth <= 360);
  renderer.setPanel(rect, radius);
}

function tick(now: number): void {
  if (!running) return;
  const frameMs = now - lastTick;
  const dt = Math.min(0.25, frameMs / 1000);
  lastTick = now;
  warmFrames += 1;
  if (playing) {
    elapsed += dt;
    if (elapsed >= DURATION) {
      elapsed = 0;
    }
    syncPlayback();
  }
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
  syncPlayback();
  syncVolume();
  document.body.classList.toggle("reduced-motion", reducedMotion);

  try {
    renderer = new LiquidRenderer(ui.canvas);
    renderer.setMotion(!reducedMotion);
    await renderer.loadBackground("/garden-replica.jpg");
    layout();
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
      const strength = Math.min(0.12, 0.03 + speed * 0.04);
      const spacing = 9.375;
      let emitAt = spacing - travel;
      travel += dist;
      while (emitAt <= dist + 0.001) {
        const t = dist > 0 ? Math.min(1, Math.max(0, emitAt / dist)) : 1;
        dropAt(
          {
            x: lastPointer.uv.x + (uv.x - lastPointer.uv.x) * t,
            y: lastPointer.uv.y + (uv.y - lastPointer.uv.y) * t,
          },
          strength,
        );
        emitAt += spacing;
      }
      travel %= spacing;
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
      dropAt(uv, 0.62);
      renderer?.pulseFlash();
      travel = 0;
      lastPointer = { x: point.clientX, y: point.clientY, t: performance.now(), uv };
    },
    onUp: () => {
      lastPointer = null;
      travel = 0;
      renderer?.setTouching(false);
    },
  });

  ui.playBtn.addEventListener("click", () => {
    playing = !playing;
    syncPlayback();
  });

  ui.prevBtn.addEventListener("click", () => {
    elapsed = 0;
    syncPlayback();
  });

  ui.nextBtn.addEventListener("click", () => {
    elapsed = 0;
    playing = true;
    syncPlayback();
  });

  ui.volume.addEventListener("input", () => {
    syncVolume();
  });
}

window.addEventListener("deviceorientation", (event) => {
  if (reducedMotion) return;
  const gamma = event.gamma ?? 0;
  const beta = event.beta ?? 0;
  tiltX = Math.min(1, Math.max(0, 0.5 + gamma / 70));
  tiltY = Math.min(1, Math.max(0, 0.5 + (beta - 45) / 90));
  renderer?.setPointer(tiltX, tiltY);
});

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
