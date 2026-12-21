import Calendar from "./calendar.mjs";
import { Camera } from "./camera.mjs";
import { ancestors, atTime, childrenOf, contains, makeRoot } from "./layout.mjs";
import { paintGrid } from "./renderer.mjs";
import { transitions } from "./transitions.mjs";

const canvas = document.getElementById("grid");
const ctx = canvas.getContext("2d");
const pointer = document.getElementById("pointer");
const pathElement = document.getElementById("path");
const scaleElement = document.getElementById("scale");
const themes = matchMedia("(prefers-color-scheme: dark)");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const query = new URLSearchParams(location.search);
const borderMode = ["lines", "gaps", "outline"].includes(query.get("grid")) ? query.get("grid") : "gaps";
const transition = transitions.includes(query.get("transition")) ? query.get("transition") : "reveal";

if (["light", "dark"].includes(query.get("theme"))) {
  document.documentElement.dataset.theme = query.get("theme");
}

const camera = new Camera();
let root, grab, active, entering, gesture, hits;
let panned = false;
let ratio = 1, colors, currentPathKey = "", framePending = false;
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
  colors = Object.fromEntries(["text", "secondary", "grid", "group", "inner", "past", "current"]
    .map(name => [name, style.getPropertyValue(`--${name}`).trim()]));
}

function resize() {
  const initialized = camera.width > 0;
  camera.resize(canvas.clientWidth, canvas.clientHeight);
  ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(camera.width * ratio);
  canvas.height = Math.round(camera.height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  if (!initialized) focus(atTime(root, 4, now()), false);
  else if (entering || gesture) focus(entering ?? active, false);
  requestFrame();
}

function focus(item, animate = true) {
  gesture = null;
  panned = false;
  const animated = animate && !reducedMotion.matches;
  entering = animated ? item : null;
  if (!animated) active = item;
  camera.focus(item, performance.now(), animated);
  requestFrame();
}

function zoomAt(x, y, delta) {
  if (!active) return;
  if (entering) {
    active = entering;
    entering = null;
  }
  const previous = gesture?.amount ?? 0;
  const amount = Math.max(-.72, Math.min(.72, previous + delta));
  gesture = { amount, anchor: camera.worldAt(x, y), lastEvent: performance.now() };
  camera.zoomAt(x, y, amount - previous, atTime(root, 7, now()));
  requestFrame();
}

function pan(dx, dy) {
  if (entering) active = entering;
  entering = gesture = null;
  panned = true;
  camera.pan(dx, dy);
  requestFrame();
}

function periodUnder(point) {
  let current = root;
  while (current.unit < active.unit) {
    const child = childrenOf(current).find(item => contains(item, point));
    if (!child) break;
    current = child;
  }
  return current.unit === active.unit ? current : active;
}

function finishGesture() {
  const { amount, anchor } = gesture;
  const period = periodUnder(anchor);
  if (amount < -.19) focus(period.parent ?? period);
  else if (amount > .19) focus(childrenOf(period).find(item => contains(item, anchor)) ?? period);
  else focus(active);
}

function paintPath(item) {
  const path = ancestors(item);
  const key = path.map(entry => entry.left + "/" + entry.unit).join(":");
  if (key === currentPathKey) return;
  currentPathKey = key;
  pathElement.replaceChildren();
  for (const [index, entry] of path.entries()) {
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
  const count = childrenOf(item).length;
  scaleElement.textContent = count ? `${Calendar.scaleNames[item.unit]} · ${count} ячеек` : Calendar.scaleNames[item.unit];
  scaleElement.dataset.unit = Calendar.scaleKeys[item.unit];
}

function render(time) {
  framePending = false;
  camera.update(time, reducedMotion.matches);
  if (!camera.moving && entering) {
    active = entering;
    entering = null;
  }
  if (!camera.moving && gesture && time - gesture.lastEvent >= 130) finishGesture();
  paintPath(active);
  const shown = entering || gesture || panned ? root : active;
  hits = paintGrid({
    ctx, camera, ratio, root: shown, active, time: now(), colors, borderMode, transition,
    reduceMotion: reducedMotion.matches
  });
  if (camera.moving || gesture) requestFrame();
}

function requestFrame() {
  if (framePending || !root) return;
  framePending = true;
  requestAnimationFrame(render);
}

function goNow() {
  const time = now();
  if (!root || time >= root.right || time < root.left) root = makeRoot(time);
  focus(atTime(root, 4, time));
}

function localPoint(event) {
  const bounds = canvas.getBoundingClientRect();
  return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
}

window.addEventListener("pointermove", event => {
  if (event.pointerType === "touch") return;
  pointer.hidden = false;
  pointer.style.transform = `translate3d(${event.clientX - 2.5}px,${event.clientY - 2.5}px,0)`;
});
window.addEventListener("blur", () => { pointer.hidden = true; });
document.documentElement.addEventListener("pointerleave", () => { pointer.hidden = true; });

canvas.addEventListener("wheel", event => {
  event.preventDefault();
  const { x, y } = localPoint(event);
  const multiplier = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? camera.height : 1;
  zoomAt(x, y, -Math.max(-180, Math.min(180, event.deltaY * multiplier)) * .0049);
}, { passive: false });

canvas.addEventListener("pointerdown", event => {
  if (event.button !== 0 || !event.isPrimary) return;
  canvas.focus({ preventScroll: true });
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
  const point = localPoint(event);
  const target = hits?.find(({ box }) => contains(box, point));
  if (target) focus(target.item);
});

canvas.addEventListener("keydown", event => {
  const centerX = camera.width / 2, centerY = camera.height / 2;
  const commands = {
    "+": () => zoomAt(centerX, centerY, Math.log(1.7)),
    "=": () => zoomAt(centerX, centerY, Math.log(1.7)),
    "-": () => zoomAt(centerX, centerY, -Math.log(1.7)),
    ArrowLeft: () => pan(65, 0), ArrowRight: () => pan(-65, 0),
    ArrowUp: () => pan(0, 65), ArrowDown: () => pan(0, -65), Home: goNow
  };
  if (!Object.hasOwn(commands, event.key)) return;
  event.preventDefault();
  commands[event.key]();
});

document.getElementById("now").addEventListener("click", goNow);
themes.addEventListener("change", () => { readColors(); requestFrame(); });

readColors();
await syncClock();
root = makeRoot(now());
resize();
new ResizeObserver(resize).observe(canvas);
setInterval(requestFrame, 250);
setInterval(syncClock, 30_000);
