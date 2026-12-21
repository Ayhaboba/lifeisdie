import Calendar from "./calendar.mjs";
import { ancestors, childrenOf } from "./layout.mjs";
import { childPresentation } from "./transitions.mjs";

function intersection(a, b) {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const width = Math.min(a.x + a.width, b.x + b.width) - x;
  const height = Math.min(a.y + a.height, b.y + b.height) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

function border(ctx, box, color, width, gap, ratio) {
  if (box.width <= gap * 2 || box.height <= gap * 2) return;
  const stroke = Math.max(1, Math.round(width * ratio));
  const align = value => (Math.round(value * ratio) + (stroke % 2) * .5) / ratio;
  const left = align(box.x + gap), top = align(box.y + gap);
  const right = align(box.x + box.width - gap), bottom = align(box.y + box.height - gap);
  ctx.strokeStyle = color;
  ctx.lineWidth = stroke / ratio;
  ctx.strokeRect(left, top, right - left, bottom - top);
}

function labelTile(ctx, item, box, state, isActive, viewport, colors) {
  if (box.width < 27 || box.height < 24 || box.x + 9 > viewport.width || box.y + 10 > viewport.height) return;
  const fontSize = isActive ? 15 : box.width < 45 ? 9 : box.width < 58 ? 10 : 12;
  const label = !isActive ? item.compact : item.unit >= 5
    ? item.label : `${Calendar.scaleNames[item.unit]}  ·  ${item.label}`;
  ctx.font = `${isActive || state === "current" ? "600" : "400"} ${fontSize}px "IBM Plex Mono", "DejaVu Sans Mono", monospace`;
  ctx.fillStyle = isActive || state === "current" ? colors.text : colors.secondary;
  ctx.textBaseline = "top";
  const padding = isActive ? 14 : box.width < 45 ? 4 : 9;
  ctx.fillText(label, box.x + padding, box.y + (isActive ? 15 : 7), box.width - padding * 2);
}

export function paintGrid({ ctx, camera, ratio, root, active, time, colors, borderMode, transition, reduceMotion }) {
  const viewport = { x: 0, y: 0, width: camera.width, height: camera.height };
  const path = new Set(ancestors(active));
  const hits = [];
  ctx.clearRect(0, 0, viewport.width, viewport.height);

  function paintItem(item, clip) {
    const box = camera.project(item);
    const exposed = intersection(box, clip);
    if (!exposed) return;
    const relative = item.unit - active.unit;
    const state = time >= item.right ? "past" : time < item.left ? "future" : "current";
    const gap = borderMode === "gaps" && relative > 0 ? (relative === 1 ? 1.55 : .8) : 0;
    if (relative === 1 && state !== "future") {
      ctx.fillStyle = state === "current" ? colors.current : colors.past;
      ctx.fillRect(box.x + gap, box.y + gap, box.width - gap * 2, box.height - gap * 2);
    }
    if (relative === 1 && exposed.width >= 18 && exposed.height >= 15) hits.push({ item, box: exposed });

    if (item.unit < 7 && box.width >= 32 && box.height >= 23) {
      const kids = childrenOf(item);
      const child = camera.project(kids[0]);
      const { alpha, aperture } = path.has(item)
        ? { alpha: 1, aperture: 1 }
        : childPresentation(transition, box, child, camera, reduceMotion);
      if (alpha > .01 && aperture > .01) {
        const edge = intersection(exposed, { ...box, width: box.width * aperture });
        if (edge) {
          ctx.save();
          ctx.globalAlpha *= alpha;
          if (aperture < 1) {
            ctx.beginPath();
            ctx.rect(edge.x, edge.y, edge.width, edge.height);
            ctx.clip();
          }
          for (const entry of kids) paintItem(entry, edge);
          ctx.restore();
        }
      }
    }

    const outline = borderMode === "outline" && item === active;
    const highlight = borderMode !== "outline" && relative === 1 && state === "current";
    const stroke = outline || highlight ? colors.group
      : relative <= (borderMode === "outline" ? 0 : 1) ? colors.grid : colors.inner;
    border(ctx, box, stroke, outline ? 2 : 1, gap, ratio);
    if (item === active || relative > 0) labelTile(ctx, item, box, state, item === active, viewport, colors);

    if (relative === 1 && state === "current" && box.width >= 52 && box.height >= 38) {
      const portion = (time - item.left) / (item.right - item.left);
      ctx.fillStyle = colors.group;
      ctx.fillRect(box.x + 7, box.y + box.height - 9, Math.max(0, (box.width - 14) * portion), 1);
    }
  }

  paintItem(root, viewport);
  return hits;
}
