export type CardLayout = {
  x: number;
  y: number;
  w: number;
  h: number;
  radius: number;
  button: { x: number; y: number; w: number; h: number };
};

export function layoutCard(cssW: number, cssH: number): CardLayout {
  const phone = cssW < 700;
  const w = phone ? Math.max(280, cssW - 28) : 360;
  const h = phone ? Math.min(420, Math.max(360, cssH - 168)) : 420;
  const x = (cssW - w) * 0.5;
  const y = (cssH - h) * 0.5 + (phone ? 12 : 8);
  const button = { x: x + 28, y: y + h - 78, w: w - 56, h: 48 };
  return { x, y, w, h, radius: 28, button };
}

export function drawCard(
  ctx: CanvasRenderingContext2D,
  layout: CardLayout,
  dpr: number,
  ripples: number,
): void {
  const { w, h, radius } = layout;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  roundRect(ctx, 0, 0, w, h, radius);
  ctx.fillStyle = "#141418";
  ctx.fill();

  // Soft monochrome glass wash.
  const wash = ctx.createLinearGradient(0, 0, 0, h);
  wash.addColorStop(0, "rgba(255,255,255,0.06)");
  wash.addColorStop(0.35, "rgba(255,255,255,0.015)");
  wash.addColorStop(1, "rgba(255,255,255,0)");
  roundRect(ctx, 0, 0, w, h, radius);
  ctx.fillStyle = wash;
  ctx.fill();

  // Small round icon.
  const ix = 36;
  const iy = 40;
  ctx.beginPath();
  ctx.arc(ix, iy, 16, 0, Math.PI * 2);
  ctx.fillStyle = "#ececf1";
  ctx.fill();
  ctx.beginPath();
  ctx.arc(ix, iy, 7, 0, Math.PI * 2);
  ctx.strokeStyle = "#141418";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(ix, iy, 11.5, -0.4, 1.6);
  ctx.strokeStyle = "#141418";
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = "#f6f6f8";
  ctx.font = '600 72px Inter, "Segoe UI", sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(String(ripples), 28, 168);

  ctx.fillStyle = "#d5d5dc";
  ctx.font = '500 18px Inter, "Segoe UI", sans-serif';
  ctx.fillText("Ripples today", 30, 198);

  drawRow(ctx, 28, 248, w - 56, "Edge travel", "18 cm");
  drawRow(ctx, 28, 292, w - 56, "Film hue", "Gold");

  const b = layout.button;
  const bx = b.x - layout.x;
  const by = b.y - layout.y;
  roundRect(ctx, bx, by, b.w, b.h, b.h * 0.5);
  ctx.fillStyle = "#f3f3f6";
  ctx.fill();
  ctx.fillStyle = "#141418";
  ctx.font = '600 16px Inter, "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("Touch me", bx + b.w * 0.5, by + b.h * 0.5 + 0.5);
}

function drawRow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  label: string,
  value: string,
): void {
  ctx.strokeStyle = "rgba(255,255,255,0.14)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y - 18);
  ctx.lineTo(x + w, y - 18);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#d0d0d8";
  ctx.font = '500 15px Inter, "Segoe UI", sans-serif';
  ctx.fillText(label, x, y);
  ctx.textAlign = "right";
  ctx.fillStyle = "#f4f4f7";
  ctx.font = '600 15px Inter, "Segoe UI", sans-serif';
  ctx.fillText(value, x + w, y);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}
