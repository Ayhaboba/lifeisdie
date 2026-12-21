import { civilDay, dayLabel, dayPeriod, grainLabel, parseDate, percentageStep, rangeLabel, timeLabel, valueLabel } from "./calendar.mjs";
import { Camera } from "./camera.mjs";
import { dayBox, paint, paintHourglass, targetAt } from "./renderer.mjs";

const $ = id => document.getElementById(id);
const canvas = $("grid"), ctx = canvas.getContext("2d");
const dialog = $("settings-dialog"), form = $("settings-form");
const camera = new Camera();
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const theme = matchMedia("(prefers-color-scheme: dark)");
const storageKey = "lifeisdie.days.v1";
let settings = null, range = null, pending = false, colors, hovered, drag;
let selectedMinute = null;
let clock = { value: Date.now(), at: performance.now() };
let activeGlass = null, sand = null, fetching = false;

function now() { return Math.floor(clock.value + performance.now() - clock.at); }

async function sync() {
  const at = performance.now();
  try {
    const response = await fetch("/api/clock");
    const {unix_ms: value} = await response.json();
    if (Number.isSafeInteger(value)) clock = {value, at: (at + performance.now()) / 2};
  } catch {
    // The local clock keeps the display available while the server reconnects.
  }
}

function readColors() {
  const style = getComputedStyle(document.documentElement);
  colors = Object.fromEntries(["text", "muted", "edge", "grid-edge", "grid-current", "future", "past", "current",
    "minute-past", "minute-future", "sand", "grain", "glint"]
    .map(name => [name, style.getPropertyValue(`--${name}`).trim()]));
}

function parseSettings(value) {
  if (!value) return null;
  const first = parseDate(value.start), last = parseDate(value.end);
  if (first === null || last === null || first > last) return null;
  return {first, last, settings: {
    start: value.start, end: value.end, display: value.display === "units" ? "units" : "percent",
    view: value.view === "glass" ? "glass" : "grid"
  }};
}

function readSettings() {
  try {
    return parseSettings(JSON.parse(localStorage.getItem(storageKey)));
  } catch {
    // Settings can still be entered for the current session.
  }
  return null;
}

function apply({first, last, settings: next}) {
  settings = next;
  const total = last - first + 1;
  const aspect = Math.max(.45, Math.min(3, camera.width / camera.height));
  if (!range || range.first !== first || range.last !== last) {
    selectedMinute = null;
    range = {first, last, total, period: {start: dayPeriod(first).start, end: dayPeriod(last).end}};
    camera.columns = Math.min(total, Math.ceil(Math.sqrt(total * aspect)));
    camera.rows = Math.ceil(total / camera.columns);
    camera.overview(false);
  }
  $("range").textContent = first === last ? dayLabel(first) : `${dayLabel(first)} — ${dayLabel(last)}`;
  $("whole").disabled = false;
  const today = civilDay(now());
  $("today").disabled = today < first || today > last;
  showView(settings.view);
}

function showView(view) {
  if (!settings) return;
  const glass = view === "glass";
  settings.view = view;
  canvas.dataset.view = view;
  canvas.setAttribute("aria-label", glass ? "Песочные часы выбранного диапазона"
    : "Холст дней. Колесо приближает, перетаскивание двигает холст.");
  $("view-grid").setAttribute("aria-pressed", String(!glass));
  $("view-glass").setAttribute("aria-pressed", String(glass));
  $("view-grid").disabled = $("view-glass").disabled = false;
  $("whole").hidden = $("today").hidden = $("summary").hidden = glass;
  if (glass) {
    hovered = drag = null;
    $("pointer").hidden = $("detail").hidden = true;
  }
  try { localStorage.setItem(storageKey, JSON.stringify(settings)); } catch {}
  schedule();
}

function showSettings() {
  $("start").value = settings?.start ?? "";
  $("end").value = settings?.end ?? "";
  form.elements.display.value = settings?.display ?? "percent";
  form.elements.view.value = settings?.view ?? "grid";
  $("form-error").hidden = true;
  $("cancel").hidden = !settings;
  dialog.showModal();
}

form.addEventListener("submit", event => {
  event.preventDefault();
  const start = $("start").value, end = $("end").value;
  const next = parseSettings({start, end, display: form.elements.display.value, view: form.elements.view.value});
  if (!next) {
    $("form-error").textContent = "Последний день должен быть не раньше первого.";
    $("form-error").hidden = false;
    return;
  }
  apply(next);
  dialog.close();
});
dialog.addEventListener("cancel", event => { if (!range) event.preventDefault(); });
$("cancel").addEventListener("click", () => dialog.close());
$("settings").addEventListener("click", showSettings);
$("view-grid").addEventListener("click", () => showView("grid"));
$("view-glass").addEventListener("click", () => showView("glass"));
$("whole").addEventListener("click", goOverview);
$("today").addEventListener("click", goToday);

function resize() {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  camera.resize(width, height);
  schedule();
}

function goToday() {
  const date = civilDay(now());
  if (!range || date < range.first || date > range.last) return;
  selectedMinute = null;
  showDay(date);
}

function goOverview() {
  selectedMinute = null;
  camera.overview();
  schedule();
}

function showDay(day) {
  const box = dayBox(day - range.first, camera.columns);
  camera.focus({x: box.x + .5, y: box.y + .5}, camera.dayScale);
  schedule();
}

function local(event) {
  const rect = canvas.getBoundingClientRect();
  return {x: event.clientX - rect.left, y: event.clientY - rect.top};
}

function zoom(point, factor) {
  if (!range || settings.view === "glass") return;
  camera.zoom(point.x, point.y, factor);
  schedule();
}

canvas.addEventListener("wheel", event => {
  event.preventDefault();
  const factor = event.deltaMode === 1 ? 18 : event.deltaMode === 2 ? camera.height : 1;
  zoom(local(event), Math.exp(-Math.max(-180, Math.min(180, event.deltaY * factor)) * .0049));
}, {passive: false});

canvas.addEventListener("dblclick", event => {
  if (!range || settings.view === "glass") return;
  const p = local(event);
  const target = targetAt(range, camera, camera.point(p.x, p.y));
  if (!target) return;
  const time = now();
  const minute = target.minute;
  const followsNow = minute && time >= minute.start && time < minute.end;
  selectedMinute = minute && !followsNow ? {day: target.day.number, index: minute.number - 1} : null;
  showDay(target.day.number);
});

canvas.addEventListener("pointerdown", event => {
  if (!range || settings.view === "glass" || event.button !== 0 || !event.isPrimary) return;
  drag = {id: event.pointerId, x: event.clientX, y: event.clientY};
  canvas.setPointerCapture(event.pointerId);
});

canvas.addEventListener("pointermove", event => {
  if (settings?.view === "glass") return;
  const point = local(event);
  if (event.pointerType !== "touch") {
    hovered = point;
    $("pointer").hidden = false;
    $("pointer").style.transform = `translate3d(${event.clientX - 2.5}px,${event.clientY - 2.5}px,0)`;
  }
  if (drag?.id === event.pointerId) {
    camera.pan(event.clientX - drag.x, event.clientY - drag.y);
    drag.x = event.clientX;
    drag.y = event.clientY;
  }
  schedule();
});

canvas.addEventListener("lostpointercapture", () => { drag = null; });
canvas.addEventListener("pointerleave", () => {
  hovered = null;
  $("pointer").hidden = true;
  $("detail").hidden = true;
});

canvas.addEventListener("keydown", event => {
  if (!range || settings.view === "glass") return;
  const center = {x: camera.width / 2, y: camera.height / 2};
  const action = {
    "+": () => zoom(center, 1.65), "=": () => zoom(center, 1.65), "-": () => zoom(center, 1 / 1.65),
    Home: goOverview, ArrowLeft: () => camera.pan(60, 0), ArrowRight: () => camera.pan(-60, 0),
    ArrowUp: () => camera.pan(0, 60), ArrowDown: () => camera.pan(0, -60)
  };
  if (!Object.hasOwn(action, event.key)) return;
  event.preventDefault();
  action[event.key]();
  schedule();
});

function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(render);
}

function render() {
  pending = false;
  camera.advance(reduced.matches);
  const time = now();
  const painter = settings?.view === "glass" ? paintHourglass : paint;
  const blend = sand?.previous ? Math.min(1, (performance.now() - sand.at) / sand.interval) : 1;
  const frame = sand && { key: sand.key, data: { ...sand.data, previous: sand.previous, blend } };
  activeGlass = painter({ctx, camera, range, now: time, colors, frame, mode: settings?.display, selectedMinute});
  if (range && settings.view === "grid") {
    $("summary").textContent = rangeLabel(range, time, settings.display);
    const target = hovered && !drag && !dialog.open ? targetAt(range, camera, camera.point(hovered.x, hovered.y)) : null;
    $("detail").hidden = !target;
    if (target) {
      const period = target.minute ?? target.day;
      const title = target.minute ? `${dayLabel(target.day.number)} · ${timeLabel(period.start)}` : dayLabel(target.day.number);
      $("detail").textContent = `${title} · ${valueLabel(period, time, settings.display, Boolean(target.minute))} · ${grainLabel(period, time)}`;
    }
  }
  if (camera.moving || (activeGlass && blend < 1)) schedule();
}

async function liveSand() {
  if (!activeGlass || fetching || document.hidden || dialog.open || reduced.matches) return;
  const {start, end} = activeGlass;
  const key = `${start}:${end}`;
  if (sand?.key === key && sand.data.step === percentageStep(activeGlass, now()) && !sand.data.moving) return;
  fetching = true;
  try {
    const response = await fetch(`/api/sand?start=${start}&end=${end}`);
    if (response.ok) {
      const data = await response.json();
      if (activeGlass?.start !== start || activeGlass?.end !== end) return;
      const previous = !reduced.matches && sand?.key === key && (sand.data.moving || data.moving)
        ? new Map(sand.data.particles.map(particle => [particle[0], particle])) : null;
      const at = performance.now();
      sand = {key, data, previous, at, interval: previous ? Math.max(25, Math.min(90, at - sand.at)) : 1};
      schedule();
    }
  } catch {
    sand = null;
  } finally {
    fetching = false;
  }
}

readColors();
resize();
new ResizeObserver(resize).observe(canvas);
theme.addEventListener("change", () => {readColors(); schedule();});
const saved = readSettings();
if (saved) apply(saved);
else {
  $("whole").disabled = $("today").disabled = $("view-grid").disabled = $("view-glass").disabled = true;
  showSettings();
}
sync().then(schedule);
setInterval(sync, 30_000);
setInterval(schedule, 300);
setInterval(liveSand, 50);
