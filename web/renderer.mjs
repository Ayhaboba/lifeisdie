import { civilDay, dayLabel, dayPeriod, grainLabel, minuteCount, minutePeriod, percentageStep, rangeLabel, valueLabel } from "./calendar.mjs";
import { drawGlass } from "./glasses.mjs";

const mono = 'ui-monospace, "DejaVu Sans Mono", monospace';

export function dayBox(index, columns) {
  return {x: index % columns, y: Math.floor(index / columns), size: 1};
}

export function minuteLayout(day) {
  const count = minuteCount(day);
  if (!count) return null;
  const columns = Math.ceil(Math.sqrt(count * 1.36));
  const rows = Math.ceil(count / columns);
  const size = Math.min(.95 / columns, .69 / rows);
  return { count, columns, rows, size, x: (1 - columns * size) / 2, y: 1 - rows * size - .024 };
}

export function minuteBox(day, layout, index) {
  return {
    x: day.x + layout.x + index % layout.columns * layout.size,
    y: day.y + layout.y + Math.floor(index / layout.columns) * layout.size,
    size: layout.size
  };
}

export function targetAt(range, camera, point) {
  const {x, y} = point, row = Math.floor(y), column = Math.floor(x);
  if (row < 0 || column < 0 || column >= camera.columns) return null;
  const index = row * camera.columns + column;
  if (index >= range.total) return null;
  const box = dayBox(index, camera.columns);
  const day = dayPeriod(range.first + index);
  if (camera.scale >= 300) {
    const layout = minuteLayout(day);
    if (layout && x >= box.x + layout.x && y >= box.y + layout.y) {
      const col = Math.floor((x - box.x - layout.x) / layout.size);
      const r = Math.floor((y - box.y - layout.y) / layout.size);
      const minute = r * layout.columns + col;
      if (col < layout.columns && r < layout.rows && minute < layout.count) {
        return {day, box: minuteBox(box, layout, minute), minute: minutePeriod(day, minute)};
      }
    }
  }
  return {day, box};
}

function intersects(box, camera) {
  return box.x < camera.width && box.y < camera.height && box.x + box.size > 0 && box.y + box.size > 0;
}

function text(ctx, label, x, y, color, size, maxWidth) {
  ctx.fillStyle = color;
  ctx.font = `500 ${size}px ${mono}`;
  ctx.textBaseline = "top";
  ctx.fillText(label, x, y, maxWidth);
}

function tile(ctx, box, fill, colors, active) {
  const gap = Math.min(1.35, box.size * .13);
  ctx.fillStyle = fill;
  ctx.fillRect(box.x + gap, box.y + gap, box.size - 2 * gap, box.size - 2 * gap);
  if (box.size >= 5) {
    ctx.strokeStyle = active ? colors["grid-current"] : colors["grid-edge"];
    ctx.lineWidth = active ? 1.65 : box.size >= 32 ? 1 : .75;
    ctx.strokeRect(box.x + gap, box.y + gap, box.size - 2 * gap, box.size - 2 * gap);
  }
}

function sandTile(ctx, box, colors, period, now, frame, height, x, y) {
  const active = now >= period.start && now < period.end + 780;
  const sandFrame = frame?.key === `${period.start}:${period.end}` ? frame.data : null;
  drawGlass(ctx, x, y, height, percentageStep(period, now) / 10_000, colors, active ? sandFrame : null);
  return active && x >= box.x && x <= box.x + box.size ? period : null;
}

function visibleBounds(camera) {
  const start = camera.point(0, 0), end = camera.point(camera.width, camera.height);
  return {
    row0: Math.max(0, Math.floor(start.y)), row1: Math.min(camera.rows, Math.ceil(end.y)),
    col0: Math.max(0, Math.floor(start.x)), col1: Math.min(camera.columns, Math.ceil(end.x))
  };
}

export function paint({ctx, camera, range, now, colors, frame, mode}) {
  ctx.clearRect(0, 0, camera.width, camera.height);
  if (!range) return null;
  const bounds = visibleBounds(camera);
  const today = civilDay(now);
  let glass = null, glassSize = 0;

  // At overview density every day still has a position. Below three pixels,
  // draw contiguous runs of equal state instead of subpixel borders.
  if (camera.scale < 3) {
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
  } else {
    for (let row = bounds.row0; row < bounds.row1; row++) {
      for (let column = bounds.col0; column < bounds.col1; column++) {
        const index = row * camera.columns + column;
        if (index >= range.total) break;
        const world = dayBox(index, camera.columns);
        const box = camera.project(world);
        const number = range.first + index;
        const state = number === today ? "current" : number < today ? "past" : "future";
        tile(ctx, box, colors[state], colors, state === "current");
        if (box.size < 39) continue;
        const day = dayPeriod(number);
        const inset = Math.min(12, box.size * .09);
        text(ctx, dayLabel(number, box.size < 115), box.x + inset, box.y + inset, colors.text, box.size < 75 ? 9 : 12, box.size - inset * 2);
        if (box.size < 95) {
          if (box.size >= 57) text(ctx, valueLabel(day, now, mode), box.x + inset, box.y + box.size - inset - 11, colors.text, 10, box.size - inset * 2);
          continue;
        }
        const layout = box.size >= 300 ? minuteLayout(day) : null;
        const header = layout ? box.size * layout.y : box.size;
        const height = layout ? Math.min(header * .74, 145) : box.size * .53;
        const gx = box.x + box.size * .5, gy = box.y + header * .11 + (layout ? 0 : 13);
        const showDayGlass = gy + height > 0 && gy < camera.height && gx > -height && gx < camera.width + height;
        if (showDayGlass) {
          const candidate = sandTile(ctx, box, colors, day, now, frame, height, gx, gy);
          if (candidate && height > glassSize) [glass, glassSize] = [candidate, height];
        }
        const valueY = layout ? box.y + Math.min(header - 17, 44) : box.y + box.size - inset - 13;
        const progressLine = valueLabel(day, now, mode);
        text(ctx, progressLine, box.x + inset, valueY, colors.text, 12, box.size - inset * 2);
        if (layout && box.size > 390) {
          text(ctx, grainLabel(day, now), box.x + inset, valueY + 16, colors.muted, 10, box.size - inset * 2);
          text(ctx, `${layout.count} мин`, box.x + inset, box.y + header - 16, colors.muted, 10, box.size - inset * 2);
        }
        if (!layout) continue;

        const first = Math.max(0, Math.floor(-(box.y + layout.y * box.size) / (layout.size * box.size)));
        const last = Math.min(layout.rows, Math.ceil((camera.height - (box.y + layout.y * box.size)) / (layout.size * box.size)));
        const current = number === today ? Math.floor((now - day.start) / 60_000) : number < today ? layout.count : -1;
        for (let r = first; r < last; r++) {
          for (let c = 0; c < layout.columns; c++) {
            const i = r * layout.columns + c;
            if (i >= layout.count) break;
            const minute = camera.project(minuteBox(world, layout, i));
            if (!intersects(minute, camera)) continue;
            tile(ctx, minute, i < current ? colors.past : i === current ? colors.current : colors.future, colors, i === current);
            if (minute.size >= 12) {
              const padding = minute.size < 22 ? 2 : 3;
              const font = minute.size < 22 ? 6 : minute.size < 40 ? 8 : 10;
              text(ctx, String(i + 1), minute.x + padding, minute.y + padding, colors.text, font, minute.size - padding * 2);
            }
            if (minute.size >= 58) {
              const interval = minutePeriod(day, i);
              const h = minute.size * .56;
              const candidate = sandTile(ctx, minute, colors, interval, now, frame, h, minute.x + minute.size / 2, minute.y + minute.size * .24);
              if (candidate && minute.size >= 95) [glass, glassSize] = [candidate, h];
              if (minute.size >= 90) text(ctx, valueLabel(interval, now, mode, true), minute.x + 4, minute.y + minute.size - 14, colors.text, 10, minute.size - 8);
            }
          }
        }
      }
    }
  }

  if (today >= range.first && today <= range.last && camera.scale < 39) {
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
  const side = Math.max(100, Math.min(650, camera.width - 26, camera.height - 26));
  const box = {x: (camera.width - side) / 2, y: (camera.height - side) / 2, size: side};
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, side, side, 12);
  ctx.fillStyle = colors.future;
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = 1;
  ctx.fill();
  ctx.stroke();
  const value = rangeLabel(range.total, now, range, mode);
  ctx.textAlign = "center";
  text(ctx, value, box.x + side / 2, box.y + side * .81, colors.text, Math.min(38, side * .084), side - 24);
  text(ctx, grainLabel(range.period, now), box.x + side / 2, box.y + side * .92, colors.muted, 11, side - 24);
  ctx.textAlign = "start";
  return sandTile(ctx, box, colors, range.period, now, frame, side * .62, box.x + side * .5, box.y + side * .12);
}

