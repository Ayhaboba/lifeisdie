import {
  civilDay, dayLabel, dayPeriod, dayTitle, grainLabel, minuteCount, minutePeriod,
  percentageStep, rangeLabel, remainingLabel, timeLabel, valueLabel
} from "./calendar.mjs";
import { drawGlass } from "./glasses.mjs";

const MINUTES_PER_ROW = 60;
const subdivisions = [
  {unit: 1000, columns: 10},
  {unit: 1, columns: 40}
];
const DETAIL_SIZE = 260;
const minuteTiles = new Map();
const FIGURES = 'ui-monospace, "DejaVu Sans Mono", monospace';
const UI = 'Inter, "Segoe UI", "DejaVu Sans", sans-serif';

export function dayBox(index, columns) {
  return {x: index % columns, y: Math.floor(index / columns), size: 1};
}

export function minuteLayout(day) {
  const count = minuteCount(day);
  if (!count) return null;
  const rows = Math.ceil(count / MINUTES_PER_ROW);
  const size = Math.min(.89 / MINUTES_PER_ROW, .59 / rows);
  return {count, rows, columns: MINUTES_PER_ROW, size, x: .083, y: .78 - rows * size};
}

export function minuteBox(day, layout, index) {
  return {
    x: day.x + layout.x + index % layout.columns * layout.size,
    y: day.y + layout.y + Math.floor(index / layout.columns) * layout.size,
    size: layout.size
  };
}

export function subLayout(parent, depth) {
  const {unit, columns} = subdivisions[depth];
  const count = Math.ceil((parent.end - parent.start) / unit);
  const rows = Math.ceil(count / columns);
  const size = Math.min(.88 / columns, .55 / rows);
  return {count, rows, columns, size, x: .06, y: .86 - size * rows, unit};
}

function indexAt(box, layout, point) {
  if (!layout) return -1;
  const x = (point.x - box.x) / box.size - layout.x;
  const y = (point.y - box.y) / box.size - layout.y;
  const col = Math.floor(x / layout.size), row = Math.floor(y / layout.size);
  const index = row * layout.columns + col;
  return col >= 0 && col < layout.columns && row >= 0 && index < layout.count ? index : -1;
}

function childBox(box, layout, index) {
  const slot = minuteBox({x: 0, y: 0}, layout, index);
  return {x: box.x + slot.x * box.size, y: box.y + slot.y * box.size, size: slot.size * box.size};
}

function childPeriod(parent, layout, index) {
  const start = parent.start + index * layout.unit;
  return {number: index + 1, start, end: Math.min(start + layout.unit, parent.end)};
}

export function detailLabel(period, now, mode, depth) {
  if (depth < 2 || mode === "percent") return valueLabel(period, now, mode, depth === 1);
  return `${grainLabel(period, now).replace(/ мс$/, "")} из ${period.end - period.start} мс`;
}

export function detailTitle(period, depth) {
  if (depth === 1) return timeLabel(period.start);
  return `${period.number}-я ${depth === 2 ? "секунда" : "миллисекунда"}`;
}

function dayAt(range, camera, {x, y}) {
  const column = Math.floor(x), row = Math.floor(y);
  if (row < 0 || column < 0 || column >= camera.columns) return -1;
  const index = row * camera.columns + column;
  return index < range.total ? index : -1;
}

function showMinutes(camera) {
  const threshold = Math.min(300, Math.min(camera.width, camera.height) * .79);
  return camera.scale >= threshold;
}

export function targetAt(range, camera, point) {
  const index = dayAt(range, camera, point);
  if (index < 0) return null;
  let box = dayBox(index, camera.columns);
  const day = dayPeriod(range.first + index);
  let period = day, depth = 0;
  if (showMinutes(camera)) {
    const layout = minuteLayout(day);
    const minute = indexAt(box, layout, point);
    if (minute >= 0) {
      box = minuteBox(box, layout, minute);
      period = minutePeriod(day, minute);
      depth = 1;
    }
  }
  const minute = depth ? period : null;
  while (depth > 0 && depth <= subdivisions.length && box.size * camera.scale >= DETAIL_SIZE) {
    const layout = subLayout(period, depth - 1);
    const child = indexAt(box, layout, point);
    if (child < 0) break;
    box = childBox(box, layout, child);
    period = childPeriod(period, layout, child);
    depth++;
  }
  return {day, box, minute, period, depth};
}

function intersects(box, camera) {
  return box.x < camera.width && box.y < camera.height && box.x + box.size > 0 && box.y + box.size > 0;
}

function text(ctx, label, x, y, color, size, maxWidth, figures = false) {
  if (maxWidth <= 0) return;
  ctx.fillStyle = color;
  ctx.font = `500 ${size}px ${figures ? FIGURES : UI}`;
  ctx.textBaseline = "top";
  ctx.fillText(label, x, y, maxWidth);
}

function tile(ctx, box, fill, colors, active) {
  const gap = Math.min(1.5, box.size * .13);
  ctx.fillStyle = fill;
  ctx.fillRect(box.x + gap, box.y + gap, box.size - 2 * gap, box.size - 2 * gap);
  if (box.size >= 5) {
    ctx.strokeStyle = active ? colors["grid-current"] : colors["grid-edge"];
    ctx.lineWidth = active ? 1.5 : box.size >= 32 ? 1 : .65;
    ctx.strokeRect(box.x + gap, box.y + gap, box.size - 2 * gap, box.size - 2 * gap);
  }
}

export function paintSand(ctx, glass, now, colors, frame) {
  const {x, y, height, period} = glass;
  const data = frame?.key === `${period.start}:${period.end}` ? frame.data : null;
  drawGlass(ctx, x, y, height, percentageStep(period, now) / 10_000, colors, data);
}

function visibleBounds(camera) {
  const start = camera.point(0, 0), end = camera.point(camera.width, camera.height);
  return {
    row0: Math.max(0, Math.floor(start.y)), row1: Math.min(camera.rows, Math.ceil(end.y)),
    col0: Math.max(0, Math.floor(start.x)), col1: Math.min(camera.columns, Math.ceil(end.x))
  };
}

function paintDenseDays(ctx, camera, bounds, range, today, colors) {
  for (let row = bounds.row0; row < bounds.row1; row++) {
    const first = row * camera.columns + bounds.col0;
    const end = Math.min(range.total, row * camera.columns + bounds.col1);
    const split = Math.max(first, Math.min(end, today - range.first));
    for (const [left, right, color] of [[first, split, colors.past], [split, end, colors.future]]) {
      if (right <= left) continue;
      const box = camera.project(dayBox(left, camera.columns));
      ctx.fillStyle = color;
      ctx.fillRect(box.x, box.y, (right - left) * camera.scale, camera.scale * .86);
    }
  }
}

function paintDayLabel(ctx, box, day, now, colors, mode) {
  const inset = Math.min(20, box.size * .095);
  const width = box.size - inset * 2;
  const size = box.size < 75 ? 10 : 13;
  text(ctx, dayLabel(day.number, box.size < 126), box.x + inset, box.y + inset, colors.text, size, width);
  if (box.size >= 57) {
    const y = box.y + inset + size + 8;
    text(ctx, valueLabel(day, now, mode), box.x + inset, y, colors.muted, size, width, true);
  }
}

function paintDayHeader(ctx, box, day, now, colors, mode, camera, today, minute) {
  const inset = Math.min(36, box.size * .083);
  const width = box.size * .6;
  const top = box.y + inset;
  const titleSize = Math.min(35, box.size * .069);
  const valueSize = Math.min(28, box.size * .055);
  const left = box.x + inset;
  text(ctx, dayTitle(day.number), left, top, colors.text, titleSize, width);
  text(ctx, valueLabel(day, now, mode), left, top + titleSize + 10, colors.text, valueSize, width, true);
  if (today) {
    text(ctx, remainingLabel(day, now), left, top + titleSize + valueSize + 19, colors.muted, 12, width);
  }
  if (!minute) return null;
  const y = top + titleSize + valueSize + (today ? 39 : 19);
  const label = `${timeLabel(minute.start)} · ${valueLabel(minute, now, mode, true)}`;
  text(ctx, label, left, y, colors.text, Math.min(14, box.size * .033), width, true);
  const height = Math.min(120, box.size * .164);
  const x = box.x + box.size * .84;
  if (!intersects({x: x - height / 2, y: top, size: height}, camera)) return null;
  return {period: minute, height, x, y: top};
}

function visibleSlots(camera, box, layout) {
  const size = layout.size * box.size;
  const x = box.x + layout.x * box.size, y = box.y + layout.y * box.size;
  return {x, y, size,
    row0: Math.max(0, Math.floor(-y / size)), row1: Math.min(layout.rows, Math.ceil((camera.height - y) / size)),
    col0: Math.max(0, Math.floor(-x / size)), col1: Math.min(layout.columns, Math.ceil((camera.width - x) / size))};
}

function cellFill(period, now, colors) {
  if (now >= period.end) return colors["minute-past"];
  return now >= period.start ? colors["grid-current"] : colors["minute-future"];
}

function repeatedTile(ctx, color, size, gap, x, y) {
  const resolution = 64;
  const inset = Math.round(gap / size * resolution);
  const key = `${color}:${inset}`;
  if (!minuteTiles.has(key)) {
    const tile = new OffscreenCanvas(resolution, resolution);
    const tileCtx = tile.getContext("2d");
    tileCtx.fillStyle = color;
    tileCtx.fillRect(inset, inset, resolution - 2 * inset, resolution - 2 * inset);
    minuteTiles.set(key, tile);
  }
  const pattern = ctx.createPattern(minuteTiles.get(key), "repeat");
  pattern.setTransform(new DOMMatrix([size / resolution, 0, 0, size / resolution, x, y]));
  return pattern;
}

function paintCell(ctx, camera, box, period, depth, now, colors, mode) {
  const current = now >= period.start && now < period.end;
  const fill = now >= period.end ? colors.past : colors.future;
  tile(ctx, box, current ? colors.current : fill, colors, current);
  const inset = Math.min(24, box.size * .085);
  const font = Math.min(32, Math.max(10, box.size * .083));
  const width = box.size * .67;
  const title = box.size < 100 && depth > 1 ? String(period.number) : detailTitle(period, depth);
  text(ctx, title, box.x + inset, box.y + inset, colors.text, font, width, true);
  if (box.size >= 100) {
    text(ctx, detailLabel(period, now, mode, depth), box.x + inset, box.y + inset + font + 5, colors.text, font * .72, width, true);
  }
  if (depth > subdivisions.length || box.size < 128) return null;
  const centered = Math.abs(box.x + box.size / 2 - camera.width / 2) <= box.size / 2 &&
    Math.abs(box.y + box.size / 2 - camera.height / 2) <= box.size / 2;
  const height = Math.min(210, box.size * .23);
  const x = box.x + box.size * .83, y = box.y + inset;
  let glass = (centered || current) && intersects({x: x - height / 2, y, size: height}, camera)
    ? {period, height, x, y} : null;
  if (box.size < DETAIL_SIZE) return glass;
  const layout = subLayout(period, depth - 1);
  const grid = visibleSlots(camera, box, layout);
  const gap = Math.min(1.1, grid.size * .15);
  for (let row = grid.row0; row < grid.row1; row++) {
    for (let col = grid.col0; col < grid.col1; col++) {
      const index = row * layout.columns + col;
      if (index >= layout.count) break;
      const slot = {x: grid.x + col * grid.size, y: grid.y + row * grid.size, size: grid.size};
      const child = childPeriod(period, layout, index);
      if (slot.size >= 40) {
        glass = paintCell(ctx, camera, slot, child, depth + 1, now, colors, mode) ?? glass;
      } else {
        ctx.fillStyle = cellFill(child, now, colors);
        ctx.fillRect(slot.x + gap, slot.y + gap, slot.size - 2 * gap, slot.size - 2 * gap);
      }
    }
  }
  return glass;
}

function paintMinuteGrid(ctx, camera, box, day, now, colors, selected, mode) {
  const layout = minuteLayout(day);
  if (!layout) return null;
  const {size, x: gridLeft, y: gridTop, row0, row1, col0, col1} = visibleSlots(camera, box, layout);
  const current = Math.floor((now - day.start) / 60_000);
  const gap = Math.min(1.1, size * .15);
  const filled = now >= day.end ? layout.count : Math.max(0, current);
  const past = size < 40 ? repeatedTile(ctx, colors["minute-past"], size, gap, gridLeft, gridTop) : null;
  const future = size < 40 ? repeatedTile(ctx, colors["minute-future"], size, gap, gridLeft, gridTop) : null;
  let glass = null;
  for (let row = row0; row < row1; row++) {
    const hour = row * MINUTES_PER_ROW;
    if (row % 4 === 0 || row === layout.rows - 1) {
      const label = timeLabel(minutePeriod(day, hour).start);
      text(ctx, label, box.x + 6, gridTop + row * size + size * .15, colors.muted,
        box.size < 450 ? 7 : 9, Math.max(8, gridLeft - box.x - 10), true);
    }
    const end = Math.min(col1, layout.count - hour);
    const y = gridTop + row * size;
    if (end <= col0) continue;
    if (size >= 40) {
      for (let col = col0; col < end; col++) {
        const x = gridLeft + col * size;
        glass = paintCell(ctx, camera, {x, y, size}, minutePeriod(day, hour + col), 1, now, colors, mode) ?? glass;
      }
      continue;
    }
    const split = Math.max(col0, Math.min(end, filled - hour));
    if (split > col0) {
      ctx.fillStyle = past;
      ctx.fillRect(gridLeft + col0 * size, y, (split - col0) * size, size);
    }
    if (split < end) {
      ctx.fillStyle = future;
      ctx.fillRect(gridLeft + split * size, y, (end - split) * size, size);
    }
    if (now < day.end && current >= hour + col0 && current < hour + end) {
      ctx.fillStyle = colors["grid-current"];
      ctx.fillRect(gridLeft + (current - hour) * size + gap, y + gap, size - 2 * gap, size - 2 * gap);
    }
    if (selected >= hour + col0 && selected < hour + end) {
      ctx.strokeStyle = colors.text;
      ctx.lineWidth = 1;
      ctx.strokeRect(gridLeft + (selected - hour) * size + gap, y + gap, size - 2 * gap, size - 2 * gap);
    }
  }
  if (row0 === 0) {
    [0, 15, 30, 45, 59].forEach(col => {
      text(ctx, `:${String(col).padStart(2, "0")}`, gridLeft + col * size,
        gridTop - 14, colors.muted, box.size < 450 ? 7 : 9, size * 2.4, true);
    });
  }
  return glass;
}

export function paint({ctx, camera, range, now, colors, mode, selectedMinute}) {
  ctx.clearRect(0, 0, camera.width, camera.height);
  if (!range) return null;
  const bounds = visibleBounds(camera);
  const today = civilDay(now);
  const detailed = showMinutes(camera);
  let glass = null;

  if (camera.scale < 3) {
    paintDenseDays(ctx, camera, bounds, range, today, colors);
  } else {
    for (let row = bounds.row0; row < bounds.row1; row++) {
      for (let column = bounds.col0; column < bounds.col1; column++) {
        const index = row * camera.columns + column;
        if (index >= range.total) break;
        const world = dayBox(index, camera.columns);
        const box = camera.project(world);
        const number = range.first + index;
        const state = number === today ? "current" : number < today ? "past" : "future";
        const selected = selectedMinute?.day === number ? selectedMinute.index : undefined;
        tile(ctx, box, colors[state], colors, state === "current" || selected !== undefined);
        if (box.size < 39) continue;
        const day = dayPeriod(number);
        if (detailed) {
          const current = state === "current" && now < day.end ? Math.floor((now - day.start) / 60_000) : undefined;
          const minute = selected ?? current;
          const interval = minute === undefined ? null : minutePeriod(day, minute);
          glass = paintDayHeader(ctx, box, day, now, colors, mode, camera, state === "current", interval) ?? glass;
          glass = paintMinuteGrid(ctx, camera, box, day, now, colors, selected, mode) ?? glass;
        } else {
          paintDayLabel(ctx, box, day, now, colors, mode);
        }
      }
    }
  }

  if (today >= range.first && today <= range.last && camera.scale < 5) {
    const box = camera.project(dayBox(today - range.first, camera.columns));
    if (intersects(box, camera)) {
      ctx.strokeStyle = colors["grid-current"];
      ctx.lineWidth = 1.4;
      const size = Math.max(box.size - 1, 3);
      ctx.strokeRect(box.x + (box.size - size) / 2, box.y + (box.size - size) / 2, size, size);
    }
  }
  return glass;
}

export function paintHourglass({ctx, camera, range, now, colors, mode}) {
  ctx.clearRect(0, 0, camera.width, camera.height);
  if (!range) return null;
  const side = Math.max(100, Math.min(640, camera.width - 32, camera.height - 32));
  const top = (camera.height - side) / 2;
  const center = camera.width / 2;
  const height = side * .68;
  ctx.textAlign = "center";
  text(ctx, rangeLabel(range, now, mode), center, top + side * .79, colors.text, Math.min(48, side * .083), side, true);
  text(ctx, grainLabel(range.period, now), center, top + side * .91, colors.muted, 12, side, true);
  ctx.textAlign = "start";
  return {period: range.period, height, x: center, y: top + side * .03};
}
