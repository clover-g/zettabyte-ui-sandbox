import "./style.css";
import { parts } from "./parts";

const list = document.querySelector<HTMLElement>("#part-list");
if (!list) throw new Error("part list");

for (const part of parts) {
  const tile = document.createElement("a");
  tile.className = "part-tile";
  tile.href = part.href;
  tile.setAttribute("aria-label", `${part.label} ${part.name}`);

  const preview = document.createElement("div");
  preview.className = "part-preview";
  preview.setAttribute("aria-hidden", "true");

  const frame = document.createElement("iframe");
  frame.src = `${part.href.replace(/\/$/, "")}/?preview=1`;
  frame.title = "";
  frame.tabIndex = -1;
  frame.loading = "eager";
  preview.append(frame);

  const meta = document.createElement("div");
  meta.className = "part-meta";

  const number = document.createElement("p");
  number.className = "part-number";
  number.textContent = part.label;

  const name = document.createElement("h3");
  name.textContent = part.name;

  const description = document.createElement("p");
  description.textContent = part.description;

  const cue = document.createElement("span");
  cue.className = "part-cue";
  cue.textContent = "開いて試す";

  meta.append(number, name, description, cue);
  tile.append(preview, meta);
  list.append(tile);
  fitPreview(preview, frame);
  const observer = new ResizeObserver(() => fitPreview(preview, frame));
  observer.observe(preview);
}

function fitPreview(preview: HTMLElement, frame: HTMLIFrameElement): void {
  const designW = 1280;
  const designH = 800;
  const width = preview.clientWidth;
  if (width <= 0) return;
  const scale = width / designW;
  frame.style.width = `${designW}px`;
  frame.style.height = `${designH}px`;
  frame.style.transform = `scale(${scale})`;
  preview.style.height = `${Math.round(designH * scale)}px`;
}
