import "./style.css";

const preview = new URLSearchParams(window.location.search).has("preview");
if (preview) document.body.classList.add("preview");

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const folders = [...document.querySelectorAll<HTMLElement>(".folder")];

type Pose = { x: number; y: number; r: number };

const restPoses: Pose[] = [
  { x: -10, y: -16, r: -5 },
  { x: -2, y: -22, r: -1 },
  { x: 8, y: -18, r: 4 },
  { x: 14, y: -14, r: 7 },
];

const fanPoses: Pose[] = [
  { x: -52, y: -62, r: -12 },
  { x: -18, y: -72, r: -4 },
  { x: 18, y: -68, r: 5 },
  { x: 50, y: -56, r: 10 },
];

function cardsOf(folder: HTMLElement): HTMLButtonElement[] {
  return [...folder.querySelectorAll<HTMLButtonElement>(".card")];
}

function applyPoses(folder: HTMLElement, open: boolean): void {
  const cards = cardsOf(folder);
  const poses = open ? fanPoses : restPoses;
  const scale = folder.clientWidth < 190 ? 0.82 : 1;
  cards.forEach((card, index) => {
    const pose = poses[Math.min(index, poses.length - 1)];
    const lift = card.classList.contains("is-lifted") && open ? -12 : 0;
    card.style.setProperty("--x", `${pose.x * scale}px`);
    card.style.setProperty("--y", `${pose.y * scale + lift}px`);
    card.style.setProperty("--r", `${pose.r}deg`);
    card.style.zIndex = String(index + 1);
    card.style.transitionDelay = reducedMotion.matches ? "0ms" : `${index * 42}ms`;
  });
}

function setOpen(folder: HTMLElement, open: boolean): void {
  folder.classList.toggle("is-open", open);
  folder.setAttribute("aria-expanded", String(open));
  if (!open) {
    cardsOf(folder).forEach((card) => card.classList.remove("is-lifted"));
    resetTilt(folder);
  }
  applyPoses(folder, open);
}

function shuffle(folder: HTMLElement): void {
  const stack = folder.querySelector(".folder-cards");
  const cards = cardsOf(folder);
  if (!stack || cards.length < 2) return;
  stack.append(cards[0]);
  applyPoses(folder, folder.classList.contains("is-open"));
}

function resetTilt(folder: HTMLElement): void {
  folder.style.setProperty("--rx", "0deg");
  folder.style.setProperty("--ry", "0deg");
  folder.style.setProperty("--sx", "50%");
  folder.style.setProperty("--sy", "28%");
}

function closeOthers(except: HTMLElement): void {
  for (const folder of folders) {
    if (folder !== except) setOpen(folder, false);
  }
}

for (const folder of folders) {
  let openedByGesture = false;
  folder.setAttribute("aria-expanded", "false");
  applyPoses(folder, false);
  resetTilt(folder);

  folder.addEventListener("pointerenter", (event) => {
    if (event.pointerType !== "mouse") return;
    closeOthers(folder);
    setOpen(folder, true);
  });

  folder.addEventListener("pointerleave", (event) => {
    if (event.pointerType !== "mouse") return;
    if (folder.contains(document.activeElement)) return;
    setOpen(folder, false);
  });

  folder.addEventListener("focusin", () => {
    closeOthers(folder);
    if (!folder.classList.contains("is-open")) openedByGesture = true;
    setOpen(folder, true);
  });

  folder.addEventListener("focusout", (event) => {
    const next = event.relatedTarget;
    if (next instanceof Node && folder.contains(next)) return;
    if (folder.matches(":hover")) return;
    setOpen(folder, false);
  });

  folder.addEventListener("pointermove", (event) => {
    if (reducedMotion.matches) return;
    const pocket = folder.querySelector<HTMLElement>(".folder-front");
    if (!pocket) return;
    const rect = pocket.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) {
      resetTilt(folder);
      return;
    }
    const px = (event.clientX - rect.left) / Math.max(rect.width, 1);
    const py = (event.clientY - rect.top) / Math.max(rect.height, 1);
    folder.style.setProperty("--ry", `${((px - 0.5) * 7).toFixed(2)}deg`);
    folder.style.setProperty("--rx", `${((0.5 - py) * 6).toFixed(2)}deg`);
    folder.style.setProperty("--sx", `${(px * 100).toFixed(1)}%`);
    folder.style.setProperty("--sy", `${(py * 100).toFixed(1)}%`);
  });

  folder.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".folder-action")) {
      setOpen(folder, true);
      shuffle(folder);
      return;
    }
    if (event.detail === 0) return;
    if (openedByGesture) {
      openedByGesture = false;
      return;
    }
    const mouse = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!folder.classList.contains("is-open")) {
      closeOthers(folder);
      setOpen(folder, true);
      return;
    }
    if (!mouse || target.closest(".folder-front") || target.closest(".card")) {
      shuffle(folder);
    }
  });

  folder.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      if (!folder.classList.contains("is-open")) setOpen(folder, true);
      else shuffle(folder);
    }
    if (event.key === "Escape") {
      setOpen(folder, false);
      folder.blur();
    }
  });

  for (const card of cardsOf(folder)) {
    card.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      if (!folder.classList.contains("is-open")) return;
      cardsOf(folder).forEach((item) => item.classList.remove("is-lifted"));
      card.classList.add("is-lifted");
      applyPoses(folder, true);
    });
    card.addEventListener("pointerleave", () => {
      card.classList.remove("is-lifted");
      applyPoses(folder, folder.classList.contains("is-open"));
    });
    card.addEventListener("focus", () => {
      cardsOf(folder).forEach((item) => item.classList.remove("is-lifted"));
      card.classList.add("is-lifted");
      applyPoses(folder, true);
    });
  }
}

document.addEventListener("pointerdown", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest(".folder")) return;
  for (const folder of folders) setOpen(folder, false);
});

window.addEventListener("resize", () => {
  for (const folder of folders) applyPoses(folder, folder.classList.contains("is-open"));
});

reducedMotion.addEventListener("change", () => {
  document.body.classList.toggle("reduced-motion", reducedMotion.matches);
});
document.body.classList.toggle("reduced-motion", reducedMotion.matches);
