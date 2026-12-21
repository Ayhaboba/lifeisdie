import {
  civilDay, dayLabel, dayPeriod, dayTitle, grainLabel, minuteCount, minutePeriod,
  percentageStep, rangeLabel, remainingLabel, timeLabel, valueLabel
} from "./calendar.mjs";
import { drawGlass } from "./glasses.mjs";

const MINUTES_PER_ROW = 60;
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

function dayAt(range, camera, {x, y}) {
  const column = Math.floor(x), row = Math.floor(y);
  if (row < 0 || column < 0 || column >= camera.columns) return -1;
  const index = row * camera.columns + column;
  return index < range.total ? index : -1;
}

function focusedDay(range, camera) {
  const threshold = Math.min(300, Math.min(camera.width, camera.height) * .79);
  if (camera.scale < threshold) return -1;
  return dayAt(range, camera, camera.point(camera.width / 2, camera.height / 2));
}

export function targetAt(range, camera, point) {
  const index = dayAt(range, camera, point);
  if (index < 0) return null;
  const box = dayBox(index, camera.columns);
  const day = dayPeriod(range.first + index);
  if (index === focusedDay(range, camera)) {
    const layout = minuteLayout(day);
    if (layout && point.x >= box.x + layout.x && point.y >= box.y + layout.y) {
      const col = Math.floor((point.x - box.x - layout.x) / layout.size);
      const row = Math.floor((point.y - box.y - layout.y) / layout.size);
      const minute = row * layout.columns + col;
      if (col < layout.columns && row < layout.rows && minute < layout.count) {
        return {day, box: minuteBox(box, layout, minute), minute: minutePeriod(day, minute)};
      }
    }
  }
  return {day, box};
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

function sandTile(ctx, colors, period, now, frame, height, x, y) {
  const active = now >= period.start && now < period.end + 1_500;
  const data = active && frame?.key === `${period.start}:${period.end}` ? frame.data : null;
  drawGlass(ctx, x, y, height, percentageStep(period, now) / 10_000, colors, data);
  return active ? period : null;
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

function paintDayHeader(ctx, box, day, now, colors, mode, frame, camera, today) {
  const inset = Math.min(36, box.size * .083);
  const width = box.size * .6;
  const top = box.y + inset;
  const titleSize = Math.min(35, box.size * .069);
  const valueSize = Math.min(28, box.size * .055);
  const left = box.x + inset;
  text(ctx, dayTitle(day.number), left, top, colors.text, titleSize, width);
  text(ctx, valueLabel(day, now, mode), left, top + titleSize + 10, colors.text, valueSize, width, true);
  if (day.number === today) {
    text(ctx, remainingLabel(day, now), left, top + titleSize + valueSize + 19, colors.muted, 12, width);
    const height = Math.min(120, box.size * .164);
    const x = box.x + box.size * .84;
    if (intersects({x: x - height / 2, y: top, size: height}, camera)) {
      return sandTile(ctx, colors, day, now, frame, height, x, top);
    }
  }
  return null;
}

function paintMinute(ctx, box, interval, current, opened, now, colors, mode, frame) {
  const before = now >= interval.end;
  if (box.size >= 23) {
    const fill = before ? colors.past : colors.future;
    tile(ctx, box, current ? colors.current : fill, colors, current);
    text(ctx, String(interval.number), box.x + 4, box.y + 4, colors.text, 10, box.size - 8, true);
    if (box.size < 58 || (!current && !opened)) return null;
    if (box.size >= 112) {
      text(ctx, valueLabel(interval, now, mode, true), box.x + 5, box.y + box.size - 15, colors.text, 11, box.size - 10, true);
    }
    return sandTile(ctx, colors, interval, now, frame, box.size * .56, box.x + box.size / 2, box.y + box.size * .24);
  }
  const fill = before ? colors["minute-past"] : colors["minute-future"];
  const gap = Math.min(1.1, box.size * .15);
  ctx.fillStyle = current ? colors["grid-current"] : fill;
  ctx.fillRect(box.x + gap, box.y + gap, box.size - 2 * gap, box.size - 2 * gap);
  return null;
}

function paintMinuteGrid(ctx, camera, world, box, day, now, colors, mode, frame) {
  const layout = minuteLayout(day);
  if (!layout) return null;
  const size = layout.size * box.size;
  const gridTop = box.y + layout.y * box.size;
  const gridLeft = box.x + layout.x * box.size;
  const first = Math.max(0, Math.floor(-gridTop / size));
  const last = Math.min(layout.rows, Math.ceil((camera.height - gridTop) / size));
  const current = Math.floor((now - day.start) / 60_000);
  let live = null;
  for (let row = first; row < last; row++) {
    const hour = row * MINUTES_PER_ROW;
    if (row % 4 === 0 || row === layout.rows - 1) {
      const label = timeLabel(minutePeriod(day, hour).start);
      text(ctx, label, box.x + 6, gridTop + row * size + size * .15, colors.muted,
        box.size < 450 ? 7 : 9, Math.max(8, gridLeft - box.x - 10), true);
    }
    for (let col = 0; col < MINUTES_PER_ROW; col++) {
      const index = hour + col;
      if (index >= layout.count) break;
      const minute = camera.project(minuteBox(world, layout, index));
      if (!intersects(minute, camera)) continue;
      const interval = minutePeriod(day, index);
      const centerX = camera.width / 2, centerY = camera.height / 2;
      const opened = centerX >= minute.x && centerX < minute.x + minute.size &&
        centerY >= minute.y && centerY < minute.y + minute.size;
      live = paintMinute(ctx, minute, interval, index === current, opened, now, colors, mode, frame) ?? live;
    }
  }
  if (first === 0) {
    [0, 15, 30, 45, 59].forEach(col => {
      text(ctx, `:${String(col).padStart(2, "0")}`, gridLeft + col * size,
        gridTop - 14, colors.muted, box.size < 450 ? 7 : 9, size * 2.4, true);
    });
  }
  return live;
}

export function paint({ctx, camera, range, now, colors, frame, mode}) {
  ctx.clearRect(0, 0, camera.width, camera.height);
  if (!range) return null;
  const bounds = visibleBounds(camera);
  const today = civilDay(now);
  const focus = focusedDay(range, camera);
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
        tile(ctx, box, colors[state], colors, index === focus || state === "current");
        if (box.size < 39) continue;
        const day = dayPeriod(number);
        if (index === focus) {
          glass = paintDayHeader(ctx, box, day, now, colors, mode, frame, camera, today);
          glass = paintMinuteGrid(ctx, camera, world, box, day, now, colors, mode, frame) ?? glass;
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

export function paintHourglass({ctx, camera, range, now, colors, frame, mode}) {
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
  return sandTile(ctx, colors, range.period, now, frame, height, center, top + side * .03);
}
