export type SurfacePoint = {
  clientX: number;
  clientY: number;
  pointerType: string;
};

type SurfaceHandlers = {
  onDown: (point: SurfacePoint) => void;
  onMove: (point: SurfacePoint, dragging: boolean) => void;
  onUp: () => void;
};

function isRangeTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("input[type='range']"));
}

function isControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest("button, a, input, textarea, select, label"));
}

function touchPoint(event: TouchEvent): SurfacePoint | null {
  const touch = event.changedTouches[0] ?? event.touches[0];
  if (!touch) return null;
  return { clientX: touch.clientX, clientY: touch.clientY, pointerType: "touch" };
}

export function simRadiusFromCss(
  panel: HTMLElement,
  sim: { w: number; h: number },
  cssPx: number,
): number {
  const rect = panel.getBoundingClientRect();
  const sx = sim.w / Math.max(rect.width, 1);
  const sy = sim.h / Math.max(rect.height, 1);
  return Math.max(1.5, cssPx * (sx + sy) * 0.5);
}

export function bindLiquidSurface(panel: HTMLElement, handlers: SurfaceHandlers): void {
  let dragging = false;
  let activePointer: number | null = null;
  let touchDriven = false;
  let rangeGesture = false;

  const capture = (pointerId: number): void => {
    try {
      panel.setPointerCapture(pointerId);
    } catch {
      // Safari can reject capture if the pointer is already gone.
    }
  };

  panel.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    capture(event.pointerId);
    if (event.pointerType === "touch") return;
    activePointer = event.pointerId;
    dragging = true;
    handlers.onDown({
      clientX: event.clientX,
      clientY: event.clientY,
      pointerType: event.pointerType,
    });
  });

  panel.addEventListener("pointermove", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (dragging && activePointer !== null && event.pointerId !== activePointer) return;
    handlers.onMove(
      { clientX: event.clientX, clientY: event.clientY, pointerType: event.pointerType },
      dragging,
    );
  });

  const endPointer = (event: PointerEvent): void => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (activePointer !== null && event.pointerId !== activePointer) return;
    if (panel.hasPointerCapture(event.pointerId)) {
      panel.releasePointerCapture(event.pointerId);
    }
    activePointer = null;
    dragging = false;
    handlers.onUp();
  };

  panel.addEventListener("pointerup", endPointer);
  panel.addEventListener("pointercancel", endPointer);
  panel.addEventListener("pointerleave", (event) => {
    if (event.pointerType === "touch" || touchDriven) return;
    if (panel.hasPointerCapture(event.pointerId)) return;
    if (dragging) return;
    handlers.onUp();
  });

  panel.addEventListener(
    "touchstart",
    (event) => {
      rangeGesture = isRangeTarget(event.target);
      if (rangeGesture) return;
      if (!isControlTarget(event.target) && event.cancelable) event.preventDefault();
      const point = touchPoint(event);
      if (!point) return;
      touchDriven = true;
      dragging = true;
      handlers.onDown(point);
    },
    { passive: false },
  );

  panel.addEventListener(
    "touchmove",
    (event) => {
      if (rangeGesture || isRangeTarget(event.target)) return;
      if (event.cancelable) event.preventDefault();
      if (!touchDriven || !dragging) return;
      const point = touchPoint(event);
      if (!point) return;
      handlers.onMove(point, true);
    },
    { passive: false },
  );

  const endTouch = (): void => {
    rangeGesture = false;
    if (!touchDriven) return;
    touchDriven = false;
    dragging = false;
    handlers.onUp();
  };

  panel.addEventListener("touchend", endTouch);
  panel.addEventListener("touchcancel", endTouch);
}
