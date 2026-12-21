"use strict";

const canvas = document.getElementById("grid");
const ctx = canvas.getContext("2d");
const pointer = document.getElementById("pointer");
const pathElement = document.getElementById("path");
const scaleElement = document.getElementById("scale");
const themes = matchMedia("(prefers-color-scheme: dark)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const query = new URLSearchParams(location.search);
const variant = ["lines", "gaps", "outline"].includes(query.get("grid")) ? query.get("grid") : "lines";

if (["light", "dark"].includes(query.get("theme"))) {
  document.documentElement.dataset.theme = query.get("theme");
}

const camera = { x: 0, y: 0, scale: 1, horizontal: 1 };
let viewport = { width: 0, height: 0, baseX: 1, baseY: 1, ratio: 1 };
let root, wheel, flight, grab, activePath, visibleCells;
let theme = {}, currentPathKey = "", framePending = false;
let clock = { monotonic: performance.now(), unix: Date.now() };

function now() {
  return Math.round(clock.unix + performance.now() - clock.monotonic);
}

async function syncClock() {
  try {
    const before = performance.now();
    const response = await fetch("/api/clock", { cache: "no-store" });
    if (!response.ok) throw new Error("Clock request failed");
    const { unix_ms: unix } = await response.json();
    if (!Number.isSafeInteger(unix)) throw new Error("Invalid clock response");
    clock = { unix, monotonic: (before + performance.now()) / 2 };
    document.getElementById("clock-warning").hidden = true;
  } catch {
    document.getElementById("clock-warning").hidden = false;
  }
}

function readColors() {
  const style = getComputedStyle(document.documentElement);
  theme = Object.fromEntries(["surface", "text", "secondary", "grid", "group", "inner", "past", "current"]
    .map(name => [name, style.getPropertyValue(`--${name}`).trim()]));
}

function node(period, x, y, width, height, parent = null) {
  return { ...period, x, y, width, height, parent, children: null };
}

function childrenOf(parent) {
  if (parent.children !== null) return parent.children;
  const items = Calendar.next(parent);
  if (!items.length) return (parent.children = []);
  const aspect = 1.6 * parent.width / parent.height;
  let columns = Math.max(1, Math.min(items.length, Math.ceil(Math.sqrt(items.length * .85 * aspect))));
  if (parent.unit === 4) columns = 6;
  if (parent.unit >= 5 && items.length === 60) columns = aspect >= .9 ? 10 : 6;
  const rows = Math.ceil(items.length / columns);
  // A fixed inset leaves room for a parent's label at every zoom level.
  const padX = parent.width * .012;
  const header = parent.height * (parent.unit < 5 ? .062 : .125);
  const footer = parent.height * .012;
  const width = (parent.width - padX * 2) / columns;
  const height = (parent.height - header - footer) / rows;
  parent.children = items.map((item, index) => node(
    item, parent.x + padX + index % columns * width,
    parent.y + header + Math.floor(index / columns) * height, width, height, parent
  ));
  return parent.children;
}

function worldAt(x, y) {
  return { x: (x - camera.x) / (viewport.baseX * camera.scale * camera.horizontal), y: (y - camera.y) / (viewport.baseY * camera.scale) };
}

function toScreen(item) {
  return {
    x: camera.x + item.x * viewport.baseX * camera.scale * camera.horizontal,
    y: camera.y + item.y * viewport.baseY * camera.scale,
    width: item.width * viewport.baseX * camera.scale * camera.horizontal,
    height: item.height * viewport.baseY * camera.scale
  };
}

function positionFor(item) {
  const scale = 1 / item.height;
  const horizontal = item.height / item.width;
  return {
    scale, horizontal,
    x: viewport.width / 2 - (item.x + item.width / 2) * viewport.baseX * scale * horizontal,
    y: viewport.height / 2 - (item.y + item.height / 2) * viewport.baseY * scale
  };
}

function atTime(unit, time) {
  let item = root;
  while (item.unit < unit) {
    const child = childrenOf(item).find(period => time >= period.left && time < period.right);
    if (!child) break;
    item = child;
  }
  return item;
}

function resize() {
  const center = viewport.width ? worldAt(viewport.width / 2, viewport.height / 2) : null;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(2, devicePixelRatio || 1);
  const margin = width < 620 ? 13 : 24;
  viewport = { width, height, baseX: Math.max(1, width - margin * 2), baseY: Math.max(1, height - margin * 2), ratio };
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  wheel = flight = null;
  if (center) {
    camera.x = width / 2 - center.x * viewport.baseX * camera.scale * camera.horizontal;
    camera.y = height / 2 - center.y * viewport.baseY * camera.scale;
  } else {
    Object.assign(camera, positionFor(atTime(4, now())));
  }
  requestFrame();
}

function zoomAt(x, y, delta) {
  const previous = wheel?.goal ?? camera.scale;
  const second = atTime(7, now());
  const maximum = Math.max(1 / second.height, 1 / (second.width * camera.horizontal)) * 1.65;
  const goal = Math.max(.53, Math.min(maximum, previous * Math.exp(delta)));
  flight = null;
  wheel = { point: worldAt(x, y), x, y, goal };
  requestFrame();
}

function focus(item, animate = true) {
  wheel = null;
  const position = positionFor(item);
  if (!animate || reducedMotion.matches) {
    Object.assign(camera, position);
    flight = null;
  } else {
    const center = worldAt(viewport.width / 2, viewport.height / 2);
    const from = { center, scale: camera.scale, horizontal: camera.horizontal };
    flight = { from, item, target: position, start: performance.now() };
  }
  requestFrame();
}

function animate(time) {
  if (wheel) {
    const diff = Math.log(wheel.goal / camera.scale);
    camera.scale = reducedMotion.matches || Math.abs(diff) < .001 ? wheel.goal : camera.scale * Math.exp(diff * .21);
    camera.x = wheel.x - wheel.point.x * viewport.baseX * camera.scale * camera.horizontal;
    camera.y = wheel.y - wheel.point.y * viewport.baseY * camera.scale;
    if (camera.scale === wheel.goal) wheel = null;
  }
  if (flight) {
    const t = Math.min(1, (time - flight.start) / 380);
    const eased = 1 - (1 - t) ** 3;
    const { from, item, target } = flight;
    camera.scale = from.scale * (target.scale / from.scale) ** eased;
    camera.horizontal = from.horizontal * (target.horizontal / from.horizontal) ** eased;
    const x = from.center.x + (item.x + item.width / 2 - from.center.x) * eased;
    const y = from.center.y + (item.y + item.height / 2 - from.center.y) * eased;
    camera.x = viewport.width / 2 - x * viewport.baseX * camera.scale * camera.horizontal;
    camera.y = viewport.height / 2 - y * viewport.baseY * camera.scale;
    if (t === 1) flight = null;
  }
  constrainCamera();
}

function constrainCamera() {
  // Retain a path back to the table even when dragging at second-level zoom.
  const projectedWidth = viewport.baseX * camera.scale * camera.horizontal;
  const projectedHeight = viewport.baseY * camera.scale;
  camera.x = Math.min(viewport.width - 30, Math.max(30 - projectedWidth, camera.x));
  camera.y = Math.min(viewport.height - 30, Math.max(30 - projectedHeight, camera.y));
}

function visible(box) {
  return box.x < viewport.width && box.y < viewport.height &&
    box.x + box.width > 0 && box.y + box.height > 0;
}

function ancestors(item) {
  const result = [];
  for (let cursor = item; cursor; cursor = cursor.parent) result.unshift(cursor);
  return result;
}

function activeNode() {
  const { x, y } = worldAt(viewport.width / 2, viewport.height / 2);
  let current = root;
  while (current.unit < 7) {
    const child = childrenOf(current).find(item =>
      x >= item.x && y >= item.y && x < item.x + item.width && y < item.y + item.height);
    if (!child) break;
    const box = toScreen(child);
    if (box.width < viewport.baseX * .63 || box.height < viewport.baseY * .63) break;
    current = child;
  }
  return current;
}

function paintPath(item) {
  activePath = ancestors(item);
  const key = activePath.map(entry => entry.left + "/" + entry.unit).join(":");
  if (key === currentPathKey) return;
  currentPathKey = key;
  pathElement.replaceChildren();
  for (const [index, entry] of activePath.entries()) {
    if (index) {
      const separator = document.createElement("span");
      separator.textContent = "/";
      separator.setAttribute("aria-hidden", "true");
      pathElement.append(separator);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = entry.label;
    button.title = Calendar.scaleNames[entry.unit];
    if (entry === item) button.setAttribute("aria-current", "true");
    button.addEventListener("click", () => focus(entry));
    pathElement.append(button);
  }
  pathElement.scrollLeft = pathElement.scrollWidth;
  scaleElement.textContent = Calendar.scaleNames[item.unit];
  scaleElement.dataset.unit = Calendar.scaleKeys[item.unit];
}

function fillTile(box, state, gap) {
  if (state === "future") return;
  ctx.fillStyle = state === "current" ? theme.current : theme.past;
  ctx.fillRect(box.x + gap, box.y + gap, box.width - gap * 2, box.height - gap * 2);
}

function border(box, color, width, gap = 0) {
  if (box.width <= gap * 2 || box.height <= gap * 2) return;
  const ratio = viewport.ratio;
  const stroke = Math.max(1, Math.round(width * ratio));
  const align = value => (Math.round(value * ratio) + (stroke % 2) * .5) / ratio;
  const left = align(box.x + gap), top = align(box.y + gap);
  const right = align(box.x + box.width - gap), bottom = align(box.y + box.height - gap);
  ctx.strokeStyle = color;
  ctx.lineWidth = stroke / ratio;
  ctx.strokeRect(left, top, right - left, bottom - top);
}

function labelTile(item, box, state, isActive) {
  if (box.width < 37 || box.height < 30 || box.x + 10 > viewport.width || box.y + 13 > viewport.height) return;
  const fontSize = isActive ? 15 : box.width < 58 ? 10 : 12;
  const label = isActive ? `${Calendar.scaleNames[item.unit]}  ·  ${item.label}` : item.compact;
  ctx.font = `${isActive || state === "current" ? "600" : "400"} ${fontSize}px "IBM Plex Mono", "DejaVu Sans Mono", monospace`;
  ctx.fillStyle = isActive || state === "current" ? theme.text : theme.secondary;
  ctx.textBaseline = "top";
  ctx.fillText(label, box.x + (isActive ? 14 : 9), box.y + (isActive ? 15 : 8), box.width - 17);
}

function paintItem(item, active, time) {
  const box = toScreen(item);
  if (!visible(box)) return;
  const relative = item.unit - active.unit;
  const state = time >= item.right ? "past" : time < item.left ? "future" : "current";
  const prominent = relative <= 1;
  const gap = variant === "gaps" && relative > 0 ? (prominent ? 1.55 : .8) : 0;
  if (relative === 1) fillTile(box, state, gap);
  if (relative >= 1 && box.width >= 22 && box.height >= 20) visibleCells.push({ item, box });

  if (item.unit < 7 && box.width >= 32 && box.height >= 23) {
    const kids = childrenOf(item);
    const child = toScreen(kids[0]);
    if (child.width >= 9 && child.height >= 7) {
      for (const entry of kids) paintItem(entry, active, time);
    }
  }

  const strongOutline = variant === "outline" && item.unit === active.unit;
  const highlight = variant !== "outline" && relative === 1 && state === "current";
  const stroke = strongOutline || highlight ? theme.group
    : relative <= (variant === "outline" ? 0 : 1) ? theme.grid : theme.inner;
  const strokeWidth = strongOutline ? 2 : 1;
  border(box, stroke, strokeWidth, gap);
  if (item === active || relative > 0) labelTile(item, box, state, item === active);

  if (relative === 1 && state === "current" && box.width >= 52 && box.height >= 38) {
    const portion = (time - item.left) / (item.right - item.left);
    ctx.fillStyle = theme.group;
    ctx.fillRect(box.x + 7, box.y + box.height - 9, Math.max(0, (box.width - 14) * portion), 1);
  }
}

function render(time) {
  framePending = false;
  animate(time);
  ctx.clearRect(0, 0, viewport.width, viewport.height);
  visibleCells = [];
  const active = activeNode();
  paintPath(active);
  paintItem(root, active, now());
  if (wheel || flight) requestFrame();
}

function requestFrame() {
  if (framePending) return;
  framePending = true;
  requestAnimationFrame(render);
}

function goNow() {
  const time = now();
  if (time >= root.right || time < root.left) root = node(Calendar.century(time), 0, 0, 1, 1);
  focus(atTime(4, time));
}

function localPoint(event) {
  const bounds = canvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

function updatePointer(event) {
  if (event.pointerType === "touch") return;
  pointer.hidden = false;
  pointer.style.transform = `translate3d(${event.clientX - 2.5}px,${event.clientY - 2.5}px,0)`;
}

function pan(dx, dy) {
  wheel = flight = null;
  camera.x += dx;
  camera.y += dy;
  constrainCamera();
  requestFrame();
}

window.addEventListener("pointermove", updatePointer);
window.addEventListener("blur", () => { pointer.hidden = true; });
document.documentElement.addEventListener("pointerleave", () => { pointer.hidden = true; });

canvas.addEventListener("wheel", event => {
  event.preventDefault();
  const { x, y } = localPoint(event);
  const multiplier = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? viewport.height : 1;
  zoomAt(x, y, -Math.max(-180, Math.min(180, event.deltaY * multiplier)) * .0049);
}, { passive: false });

canvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || !event.isPrimary) return;
  canvas.focus({ preventScroll: true });
  wheel = flight = null;
  grab = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", event => {
  if (!grab || grab.pointerId !== event.pointerId) return;
  pan(event.clientX - grab.x, event.clientY - grab.y);
  grab.x = event.clientX;
  grab.y = event.clientY;
});

canvas.addEventListener("lostpointercapture", () => { grab = null; });

canvas.addEventListener("dblclick", event => {
  const { x, y } = localPoint(event);
  const nextLevel = activePath.at(-1).unit + 1;
  const target = visibleCells.find(({ item, box }) => item.unit === nextLevel
    && x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height);
  if (target) focus(target.item);
});

canvas.addEventListener("keydown", event => {
  const centerX = viewport.width / 2, centerY = viewport.height / 2;
  const commands = {
    "+": () => zoomAt(centerX, centerY, Math.log(1.7)),
    "=": () => zoomAt(centerX, centerY, Math.log(1.7)),
    "-": () => zoomAt(centerX, centerY, -Math.log(1.7)),
    ArrowLeft: () => pan(65, 0), ArrowRight: () => pan(-65, 0),
    ArrowUp: () => pan(0, 65), ArrowDown: () => pan(0, -65), Home: goNow
  };
  if (!commands[event.key]) return;
  event.preventDefault();
  commands[event.key]();
});

document.getElementById("now").addEventListener("click", goNow);
themes.addEventListener("change", () => { readColors(); requestFrame(); });

async function init() {
  readColors();
  await syncClock();
  root = node(Calendar.century(now()), 0, 0, 1, 1);
  resize();
  new ResizeObserver(resize).observe(canvas);
  setInterval(requestFrame, 250);
  setInterval(syncClock, 30_000);
}

init();
