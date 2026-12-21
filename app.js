"use strict";

const $ = id => document.getElementById(id);
const app = {
  unit: "day", anchor: null, route: [], page: null, pan: { x: 0, y: 0 },
  zoomStarted: 0, zoomDirection: 1, children: [], key: "", hits: [], hover: null
};
const STORAGE = "lifeisdie.birth.v1";
const HORIZON_STORAGE = "lifeisdie.horizon.v1";
const EXAMPLE = new Date(2000, 1, 29, 12).getTime();
const PAGE_SIZE = 24;
const symbols = ["∞", "10³", "10²", "г", "мес", "нд", "д", "ч", "мин", "с", "мс"];
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let origin = readOrigin();
let horizon = readHorizon();
let noticeTimer;

function readOrigin() {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE));
    if (value && Number.isFinite(value.time) && value.time >= Time.min &&
        value.time <= Date.now() && typeof value.date === "string" && typeof value.clock === "string") {
      return value;
    }
  } catch {
    // An unavailable or malformed browser store falls back to the example.
  }
  return null;
}

function readHorizon() {
  try {
    const value = JSON.parse(localStorage.getItem(HORIZON_STORAGE));
    if (value && ["date", "years"].includes(value.mode) && Number.isFinite(value.time) &&
      value.time >= Time.min && value.time < Time.max) return value;
  } catch {
    // The horizon is optional and can remain unset if storage is unavailable.
  }
  return null;
}

function birthTime() { return origin?.time ?? EXAMPLE; }
function formatNumber(value) { return Time.count.format(value); }
function setText(element, value) { if (element.textContent !== value) element.textContent = value; }
function lifeDays(now) { return Math.floor((now - Math.min(now, birthTime())) / 86_400_000); }
function dayWord(days) { return Time.chooseWord(days, ["день", "дня", "дней"]); }
function remainingText(now) {
  if (!horizon) return "Не задан";
  if (now >= horizon.time) return "Дата наступила";
  const days = Math.ceil((horizon.time - now) / 86_400_000);
  return `${formatNumber(days)} ${dayWord(days)}`;
}

function todayData(now) {
  const [left, right] = Time.bounds("day", now);
  const ms = now - left;
  return { ms, seconds: Math.floor(ms / 1000), minutes: Math.floor(ms / 60_000),
    hours: Math.floor(ms / 3_600_000), fraction: Time.fraction(now, left, right) };
}

function percentText(fraction) { return `${formatNumber(Math.floor(fraction * 1000) / 10)}%`; }

function paintToday(now) {
  const today = todayData(now);
  setText($("today-percent"), percentText(today.fraction));
  $("today-bar").style.width = `${today.fraction * 100}%`;
  for (const key of ["hours", "minutes", "seconds", "ms"]) {
    setText($(`today-${key}`), formatNumber(today[key]));
  }
}

function notify(message) {
  const box = $("notice");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { box.hidden = true; }, 4800);
}

function paintLife(now) {
  const lived = lifeDays(now);
  setText($("life-days"), formatNumber(lived));
  setText($("life-unit"), dayWord(lived));
  setText($("life-age"), Time.age(Math.min(now, birthTime()), now));
  setText($("life-origin"), `С ${Time.numericDate.format(birthTime())}`);
  setText($("remaining"), remainingText(now));
  setText($("horizon-date"), horizon ? Time.calendarDate.format(horizon.time) : "Горизонт можно указать в настройках");
  $("demo").hidden = Boolean(origin);
  setText($("settings"), origin || horizon ? "Настройки отсчёта" : "Настроить отсчёт");
}

function navigate(unit, anchor, direction = 1) {
  app.unit = unit;
  app.anchor = anchor === null ? null : Time.clamp(anchor);
  app.pan = { x: 0, y: 0 };
  app.page = null;
  app.hover = null;
  $("cube-tip").hidden = true;
  app.zoomStarted = performance.now();
  app.zoomDirection = direction;
  render(performance.now());
}

function zoomIn(item = null) {
  const next = Time.childOf[app.unit];
  if (!next) return;
  const now = Date.now();
  const focus = item
    ? (item.start <= now && now < item.end ? null : item.start)
    : (app.anchor ?? now);
  app.route.push(app.unit);
  navigate(next, item || app.anchor !== null ? focus : null);
}

function zoomOut() {
  if (app.unit === "infinity") return;
  const index = Time.mainPath.indexOf(app.unit);
  const larger = app.route.pop() ?? (app.unit === "week" ? "year" : Time.mainPath[index - 1]);
  navigate(larger, app.anchor, -1);
}

function movePeriod(direction) {
  if (app.unit === "infinity") return;
  const [left, right] = Time.bounds(app.unit, app.anchor ?? Date.now());
  if ((direction < 0 && left <= Time.min) || (direction > 0 && right >= Time.max)) return;
  const adjacent = direction > 0 ? right : left - 1;
  navigate(app.unit, adjacent);
}

function setNow() { navigate(app.unit, null); }

function describeBounds(unit, left, right) {
  if (unit === "infinity") return "1–9000 годы · условный горизонт";
  if (unit === "millisecond") return Time.numericDate.format(left);
  if (["hour", "minute", "second"].includes(unit)) {
    const end = new Date(right), begin = new Date(left);
    const offsets = end.getTimezoneOffset() !== begin.getTimezoneOffset();
    const format = time => offsets
      ? time.toLocaleTimeString("ru-RU", { timeZoneName: "shortOffset" })
      : Time.clock.format(time);
    return `${Time.numericDate.format(left)} · ${format(begin)}–${format(end)}`;
  }
  if (unit === "day") {
    const hours = (right - left) / 3_600_000;
    return `${formatNumber(hours)} ${Time.chooseWord(hours, ["час", "часа", "часов"])} в этом дне`;
  }
  return `${Time.numericDate.format(left)} — ${Time.numericDate.format(right - 1)}`;
}

function status(item, now) {
  if (now >= item.end) return "past";
  return now < item.start ? "future" : "current";
}

function paintChildren(now) {
  const count = app.children.length;
  const totalPages = Math.ceil(count / PAGE_SIZE);
  const current = app.children.findIndex(item => status(item, now) === "current");
  const autoPage = Math.max(0, Math.floor(current / PAGE_SIZE));
  const page = Math.max(0, Math.min(totalPages - 1, app.page ?? autoPage));
  app.displayPage = page;
  const key = `${app.key}:${page}`;
  if (app.gridKey !== key) {
    app.gridKey = key;
    $("children").replaceChildren();
    setText($("children-label"), Time.plurals[Time.childOf[app.unit]] ?? "Внутри куба");
    $("paging").hidden = totalPages <= 1;
    $("legend").hidden = count === 0;
    setText($("page-num"), `${page + 1}/${totalPages}`);
    $("page-prev").disabled = page === 0;
    $("page-next").disabled = page >= totalPages - 1;
    if (count === 0) {
      const text = document.createElement("p");
      text.className = "terminal";
      text.textContent = "Миллисекунда — самый мелкий масштаб.";
      $("children").append(text);
      return;
    }
    const next = Time.childOf[app.unit];
    for (const item of app.children.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE)) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = Time.short(next, item.start);
      button.title = Time.title(next, item.start);
      button.setAttribute("aria-label", `Открыть ${button.title}`);
      button.addEventListener("click", () => zoomIn(item));
      $("children").append(button);
    }
  }
  for (const [index, button] of Array.from($("children").children).entries()) {
    const item = app.children[page * PAGE_SIZE + index];
    if (!item) break;
    const className = `child ${status(item, now)}`;
    if (button.className !== className) button.className = className;
  }
}

function polygon(ctx, points, fill, stroke, width = 1) {
  ctx.beginPath();
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(); }
}

function line(ctx, a, b, color, width = 1) {
  ctx.beginPath();
  ctx.moveTo(...a);
  ctx.lineTo(...b);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

function box(ctx, project, x, y, z, side, height, palette, stroke, width = .8) {
  const X = x + side, Y = y + side, Z = z + height;
  const a = project(x, y, z), b = project(X, y, z), c = project(x, Y, z);
  const top = project(x, y, Z), right = project(X, y, Z), left = project(x, Y, Z), back = project(X, Y, Z);
  const faces = [[a, c, left, top], [a, b, right, top], [top, right, back, left]];
  faces.forEach((face, i) => polygon(ctx, face, palette?.[i], stroke, width));
  return faces;
}

const PALETTES = {
  future: ["#30293970", "#3a304970", "#51436166"],
  current: ["#9782b4", "#baa7d5", "#e2d4f7"],
  past: ["#534362", "#78628d", "#a08ab7"]
};

function fitCanvas(canvas) {
  const ratio = Math.min(2, canvas.ownerDocument.defaultView.devicePixelRatio || 1);
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const pixelsX = Math.round(width * ratio), pixelsY = Math.round(height * ratio);
  if (canvas.width !== pixelsX || canvas.height !== pixelsY) {
    canvas.width = pixelsX;
    canvas.height = pixelsY;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}

function drawCube(now, frame, left, right) {
  const { ctx, width, height } = fitCanvas($("cube"));
  if (!width || !height) return;
  let scale = Math.min(width * .44, (height - 167) / 1.95, 460);
  const progress = reducedMotion.matches ? 1 : Math.min(1, (frame - app.zoomStarted) / 270);
  scale *= 1 + .14 * app.zoomDirection * (1 - progress) ** 3;
  const cx = width / 2 + app.pan.x;
  const cy = height * .5 + scale * .52 + 6 + app.pan.y;
  const project = (x, y, z) => [cx + scale * (x - y) * .866, cy + scale * ((x + y) * .475 - z)];
  const p = (x, y, z) => project(x - .5, y - .5, z);
  const fill = Time.fraction(now, left, right);

  // The outer cube shows the continuous fraction. The smaller cubes show individual periods.
  polygon(ctx, [p(0,0,-.045), p(1,0,-.045), p(1,1,-.045), p(0,1,-.045)], "#100d19b0", "#4b405e");
  for (let i = 0; i <= 8; i++) {
    line(ctx, p(i / 8, 0, 0), p(i / 8, 1, 0), "#77678638");
    line(ctx, p(0, i / 8, 0), p(1, i / 8, 0), "#77678638");
  }
  line(ctx, p(1, 1, 0), p(1, 1, 1), "#8f7dac60");
  line(ctx, p(1, 1, 0), p(0, 1, 0), "#8f7dac60");
  line(ctx, p(1, 1, 0), p(1, 0, 0), "#8f7dac60");
  if (fill > 0) {
    box(ctx, p, 0, 0, 0, 1, fill, ["#af91d023", "#b799db2b", "#d4b8ff19"], "#9b82b960");
  }
  for (let i = 1; i < 10; i++) {
    const z = i / 10;
    line(ctx, p(0, 0, z), p(1, 0, z), "#b29dc524");
    line(ctx, p(0, 0, z), p(0, 1, z), "#b29dc524");
  }

  const children = app.children;
  const groupSize = Math.ceil(children.length / 64) || 1;
  const shown = Math.ceil(children.length / groupSize);
  const sideCount = Math.ceil(Math.cbrt(shown)) || 1;
  const spacing = .82 / sideCount;
  const side = spacing * .77;
  const points = [];
  for (let i = 0; i < shown; i++) {
    const layer = (i / (sideCount * sideCount)) | 0;
    const slot = i % (sideCount * sideCount);
    const x = sideCount - 1 - (slot % sideCount), y = sideCount - 1 - ((slot / sideCount) | 0);
    const first = children[i * groupSize], last = children[Math.min(children.length - 1, (i + 1) * groupSize - 1)];
    const group = children.slice(i * groupSize, (i + 1) * groupSize);
    const item = group.find(interval => status(interval, now) === "current") ?? first;
    points.push({ x, y, layer, item, first, last });
  }
  points.sort((a, b) => a.layer - b.layer || (b.x + b.y) - (a.x + a.y));
  app.hits = [];
  let target = p(.5, .5, fill);
  for (const point of points) {
    const { x, y, layer, first, last, item } = point;
    const u = .09 + x * spacing, v = .09 + y * spacing, z = .08 + layer * spacing;
    const state = status({ start: first.start, end: last.end }, now);
    const hovered = app.hover?.start === item.start;
    const faces = box(ctx, p, u, v, z, side, side, PALETTES.future, hovered ? "#f5ebff" : "#776588a0", hovered ? 1.5 : .8);
    const subFill = Time.fraction(now, first.start, last.end);
    if (subFill > 0) {
      box(ctx, p, u, v, z, side, side * subFill, PALETTES[state], hovered ? "#fff" : "#c5b3db9c");
    }
    if (state === "current") {
      box(ctx, p, u, v, z, side, side, null, "#f1dfff", 1.2);
      target = p(u + side / 2, v + side / 2, z + side * subFill);
    }
    app.hits.push({ faces, item, first, last });
  }

  box(ctx, p, 0, 0, 0, 1, 1, null, "#a895c2a8", 1.1);
  if (now >= left && now < right && !reducedMotion.matches) {
    const top = p(.5, .5, 1.08);
    const glow = ctx.createRadialGradient(...top, 0, ...top, 12);
    glow.addColorStop(0, "#eee0ffd0");
    glow.addColorStop(1, "#eee0ff00");
    ctx.fillStyle = glow;
    ctx.fillRect(top[0] - 12, top[1] - 12, 24, 24);
    for (let i = 0; i < 18; i++) {
      const t = (frame / 720 + i * .38197) % 1;
      const spread = Math.sin(i * 83.1) * (2 + 5 * t);
      const x = top[0] + (target[0] - top[0]) * t + spread;
      const y = top[1] + (target[1] - top[1]) * t ** 1.17;
      ctx.fillStyle = i % 3 ? "#d9c6f7a8" : "#fff3ffde";
      ctx.fillRect(x, y, i % 3 ? 1.3 : 2, i % 3 ? 1.3 : 2);
    }
  }
}

function render(frame) {
  const now = Date.now();
  const [left, right] = Time.bounds(app.unit, app.anchor ?? now);
  const key = `${app.unit}:${left}`;
  if (app.key !== key) {
    app.key = key;
    app.children = Time.split(app.unit, left, right);
  }
  const fill = Time.fraction(now, left, right);
  const percent = fill === 1 ? "100" : fill === 0 ? "0" : (Math.floor(fill * 10_000) / 100).toFixed(2).replace(".", ",");
  setText($("clock"), Time.clock.format(now));
  setText($("breadcrumb"), app.unit === "week" ? "Масштаб / Неделя ISO" : `Масштаб / ${Time.labels[app.unit]}`);
  setText($("period-title"), Time.title(app.unit, left));
  setText($("percent"), `${percent}%`);
  setText($("period-state"), { past: "Завершён", future: "Впереди", current: "Идёт сейчас" }[status({ start: left, end: right }, now)]);
  setText($("bounds"), describeBounds(app.unit, left, right));
  const capacity = right - left;
  const elapsed = Math.min(capacity, Math.max(0, now - left));
  setText($("grains"), `${formatNumber(elapsed)} из ${formatNumber(capacity)} мс`);
  $("bar").style.width = `${fill * 100}%`;
  $("progress").setAttribute("aria-valuenow", (fill * 100).toFixed(2));
  $("in").disabled = !Time.childOf[app.unit];
  $("out").disabled = app.unit === "infinity";
  $("prev").disabled = app.unit === "infinity" || left === Time.min;
  $("next").disabled = app.unit === "infinity" || right === Time.max;
  for (const button of $("scales").children) {
    button.setAttribute("aria-current", String(button.dataset.unit === app.unit));
  }
  paintLife(now);
  paintToday(now);
  paintChildren(now);
  drawCube(now, frame, left, right);
}

function pointInPolygon(x, y, points) {
  return points.every(([px, py], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return (nx - px) * (y - py) - (ny - py) * (x - px) >= -1;
  }) || points.every(([px, py], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    return (nx - px) * (y - py) - (ny - py) * (x - px) <= 1;
  });
}

function hitAt(x, y) {
  for (let i = app.hits.length - 1; i >= 0; i--) {
    const hit = app.hits[i];
    if (hit.faces.some(face => pointInPolygon(x, y, face))) return hit;
  }
  return null;
}

function setupCanvas() {
  const canvas = $("cube");
  let drag = null;
  let lastWheel = -Infinity;
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    const now = performance.now();
    if (now - lastWheel < 280 || !event.deltaY) return;
    lastWheel = now;
    if (event.deltaY > 0) zoomOut();
    else zoomIn(hitAt(event.offsetX, event.offsetY)?.item);
  }, { passive: false });
  canvas.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary) return;
    drag = { x: event.clientX, y: event.clientY, panX: app.pan.x, panY: app.pan.y, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    const tip = $("cube-tip");
    if (drag) {
      const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
      if (drag.moved || Math.abs(dx) + Math.abs(dy) > 5) {
        drag.moved = true;
        canvas.classList.add("grabbing");
        const w = canvas.clientWidth * .4, h = canvas.clientHeight * .35;
        app.pan.x = Math.min(w, Math.max(-w, drag.panX + dx));
        app.pan.y = Math.min(h, Math.max(-h, drag.panY + dy));
        tip.hidden = true;
      }
      return;
    }
    const hit = hitAt(event.offsetX, event.offsetY);
    app.hover = hit?.item ?? null;
    tip.hidden = !hit;
    if (!hit) return;
    const next = Time.childOf[app.unit];
    const label = hit.first === hit.last
      ? Time.title(next, hit.item.start)
      : `${Time.short(next, hit.first.start)}–${Time.short(next, hit.last.start)}`;
    setText(tip, label);
    tip.style.left = `${Math.min(canvas.clientWidth - tip.offsetWidth - 8, event.offsetX + 12)}px`;
    tip.style.top = `${event.offsetY + 13}px`;
  });
  canvas.addEventListener("pointerup", event => {
    if (drag && !drag.moved) {
      const hit = hitAt(event.offsetX, event.offsetY);
      if (hit) zoomIn(hit.item);
    }
    drag = null;
    canvas.classList.remove("grabbing");
  });
  canvas.addEventListener("lostpointercapture", () => {
    drag = null;
    canvas.classList.remove("grabbing");
  });
  canvas.addEventListener("pointerleave", () => {
    app.hover = null;
    $("cube-tip").hidden = true;
  });
}

function makeWidget(doc, root) {
  const section = doc.createElement("section");
  section.className = "widget-card";
  section.innerHTML = `
    <p class="widget-label"></p>
    <div><p class="widget-days"></p><p class="widget-remaining"></p><p class="widget-daily"></p><p class="widget-units"></p></div>
    <canvas aria-hidden="true"></canvas>`;
  root.append(section);
  const label = section.querySelector(".widget-label");
  const days = section.querySelector(".widget-days");
  const remaining = section.querySelector(".widget-remaining");
  const daily = section.querySelector(".widget-daily");
  const units = section.querySelector(".widget-units");
  const canvas = section.querySelector("canvas");
  function paint() {
    const now = Date.now();
    const total = lifeDays(now);
    const today = todayData(now);
    const fraction = today.fraction;
    setText(label, origin ? "Прожито" : "Прожито · пример");
    setText(days, `${formatNumber(total)} ${dayWord(total)}`);
    setText(remaining, horizon ? `До ${Time.numericDate.format(horizon.time)} · ${remainingText(now)}` : "Личный горизонт не задан");
    setText(daily, `Сегодня прошло ${percentText(fraction)}`);
    setText(units, `${formatNumber(today.hours)} ч · ${formatNumber(today.minutes)} мин · ${formatNumber(today.seconds)} с · ${formatNumber(today.ms)} мс`);
    const { ctx } = fitCanvas(canvas);
    const draw = (x, y, z) => [27 + 22 * (x - y), 30 + 11 * (x + y - 1) - 25 * z];
    if (fraction) box(ctx, draw, 0, 0, 0, 1, fraction, ["#6e5e88", "#9d87bc", "#dacaf3"], "#a791be");
    box(ctx, draw, 0, 0, 0, 1, 1, null, "#b8a8cf");
  }
  paint();
  // The host schedules updates even if the picture-in-picture document is unfocused.
  const timer = window.setInterval(paint, 100);
  doc.defaultView.addEventListener("pagehide", () => window.clearInterval(timer), { once: true });
}

async function openWidget() {
  if ("documentPictureInPicture" in window) {
    try {
      if (documentPictureInPicture.window) {
        documentPictureInPicture.window.focus();
        return;
      }
      const widget = await documentPictureInPicture.requestWindow({ width: 375, height: 162 });
      widget.document.title = "Кубы времени · Виджет";
      widget.document.documentElement.lang = "ru";
      const sheet = widget.document.createElement("link");
      sheet.rel = "stylesheet";
      sheet.href = new URL("style.css", location.href);
      widget.document.head.append(sheet);
      widget.document.body.className = "widget-mode";
      makeWidget(widget.document, widget.document.body);
      return;
    } catch {
      const fallback = window.open("#widget", "lifeisdie_widget", "popup,width=375,height=162");
      if (fallback) return notify("Открыт отдельный виджет. Закрепите его средствами оконного менеджера.");
      notify("Открытие отдельного окна заблокировано браузером.");
      return;
    }
  }
  const fallback = window.open("#widget", "lifeisdie_widget", "popup,width=375,height=162");
  if (fallback) return notify("Открыт отдельный виджет. Закрепите его средствами оконного менеджера.");
  notify("Разрешите всплывающие окна для работы виджета.");
}

function setupBirthDialog() {
  const dialog = $("birth-dialog"), birthday = $("birthday"), birthclock = $("birthtime");
  const mode = $("horizon-mode"), date = $("target-date"), years = $("target-years");
  const preview = $("planned-date");
  let editedYears = false;
  const plannedTime = () => {
    if (mode.value === "date") return new Date(`${date.value}T00:00`).getTime();
    if (mode.value !== "years" || !years.value) return NaN;
    if (horizon?.mode === "years" && !editedYears && Number(years.value) === horizon.years) return horizon.time;
    return Time.addCalendarYears(Date.now(), Number(years.value));
  };
  const updateFields = () => {
    for (const [input, name] of [[date, "date"], [years, "years"]]) {
      input.hidden = mode.value !== name;
      input.required = !input.hidden;
      $(`${input.id}-label`).hidden = input.hidden;
    }
    const time = plannedTime();
    preview.hidden = mode.value !== "years" || !Number.isFinite(time);
    if (!preview.hidden) setText(preview, `Выбранная дата · ${Time.calendarDate.format(time)}`);
  };
  $("settings").addEventListener("click", () => {
    const today = new Date();
    birthday.max = `${Time.pad(today.getFullYear(), 4)}-${Time.pad(today.getMonth() + 1)}-${Time.pad(today.getDate())}`;
    birthday.value = origin?.date ?? "";
    birthclock.value = origin?.clock ?? "";
    birthday.setCustomValidity("");
    mode.value = horizon?.mode ?? "none";
    date.value = horizon?.date ?? "";
    years.value = horizon?.years ?? "";
    editedYears = false;
    updateFields();
    dialog.showModal();
  });
  mode.addEventListener("change", updateFields);
  years.addEventListener("input", () => { editedYears = true; updateFields(); });
  $("cancel").addEventListener("click", () => dialog.close());
  for (const input of [birthday, birthclock]) {
    input.addEventListener("input", () => birthday.setCustomValidity(""));
  }
  $("birth-form").addEventListener("submit", event => {
    event.preventDefault();
    const time = new Date(`${birthday.value}T${birthclock.value || "00:00"}`).getTime();
    if (birthday.value && (!Number.isFinite(time) || time > Date.now() || time < Time.min)) {
      birthday.setCustomValidity("Укажите дату и время, которые уже наступили.");
      birthday.reportValidity();
      return;
    }
    origin = birthday.value ? { time, date: birthday.value, clock: birthclock.value } : null;
    const target = plannedTime();
    horizon = mode.value === "none" ? null : {
      mode: mode.value, time: target,
      date: mode.value === "date" ? date.value : "",
      years: mode.value === "years" ? Number(years.value) : null
    };
    try {
      localStorage.setItem(STORAGE, JSON.stringify(origin));
      localStorage.setItem(HORIZON_STORAGE, JSON.stringify(horizon));
    } catch {
      notify("Дата сохранена на время работы окна. Хранилище браузера недоступно.");
    }
    dialog.close();
    paintLife(Date.now());
  });
}

function setupMain() {
  // Weeks are accessible without implying they partition the months.
  const order = [...Time.mainPath, "week"];
  for (const unit of order) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `scale ${unit}`;
    button.dataset.unit = unit;
    const glyph = document.createElement("span");
    glyph.setAttribute("aria-hidden", "true");
    glyph.textContent = symbols[Time.scales.indexOf(unit)];
    button.append(glyph, Time.labels[unit]);
    button.addEventListener("click", () => {
      app.route = [];
      navigate(unit, app.anchor, Time.scales.indexOf(unit) < Time.scales.indexOf(app.unit) ? -1 : 1);
    });
    $("scales").append(button);
  }

  $("prev").addEventListener("click", () => movePeriod(-1));
  $("next").addEventListener("click", () => movePeriod(1));
  $("now").addEventListener("click", setNow);
  $("in").addEventListener("click", () => zoomIn());
  $("out").addEventListener("click", zoomOut);
  $("page-prev").addEventListener("click", () => { app.page = app.displayPage - 1; });
  $("page-next").addEventListener("click", () => { app.page = app.displayPage + 1; });
  $("widget").addEventListener("click", openWidget);
  document.addEventListener("keydown", event => {
    if ($("birth-dialog").open || event.ctrlKey || event.metaKey || event.altKey || event.target.matches("input")) return;
    const action = {
      ArrowLeft: () => movePeriod(-1), ArrowRight: () => movePeriod(1),
      "+": () => zoomIn(), "=": () => zoomIn(), "-": zoomOut, Home: setNow
    }[event.key];
    if (action) {
      event.preventDefault();
      action();
    }
  });
  setupBirthDialog();
  setupCanvas();
  let lastFrame = -Infinity;
  function tick(frame) {
    if (frame - lastFrame >= (reducedMotion.matches ? 100 : 27)) {
      lastFrame = frame;
      render(frame);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

window.addEventListener("storage", event => {
  if (event.key === STORAGE) origin = readOrigin();
  if (event.key === HORIZON_STORAGE) horizon = readHorizon();
});
if (location.hash === "#widget") {
  document.title = "Кубы времени · Виджет";
  document.body.classList.add("widget-mode");
  // A file:// popup may not receive storage events in all browsers.
  if (window.opener) {
    try { ({ origin, horizon } = window.opener.getLifeisdieSettings()); } catch { /* use local settings */ }
  }
  makeWidget(document, document.body);
} else {
  window.getLifeisdieSettings = () => ({ origin, horizon });
  setupMain();
}
