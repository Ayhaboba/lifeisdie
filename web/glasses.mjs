const WIDTH = 37;
const HEIGHT = 28;
const CENTER = WIDTH >> 1;
const NECK = 1.4;
const SLOPE = .58;
const WALL_SLOPE = (WIDTH / 2 - NECK) / HEIGHT;
const CHAMBER_AREA = 2 * NECK * HEIGHT + WALL_SLOPE * HEIGHT ** 2;

export function upperDepth(fraction) {
  const area = CHAMBER_AREA * fraction;
  return area / (NECK + Math.sqrt(NECK ** 2 + WALL_SLOPE * area));
}

export function lowerArea(peak) {
  const start = Math.max(0, peak);
  const join = Math.min(HEIGHT, Math.max(start, (peak + SLOPE * NECK) / (1 - SLOPE * WALL_SLOPE)));
  return ((join - peak) ** 2 - (start - peak) ** 2) / SLOPE
    + 2 * NECK * (HEIGHT - join) + WALL_SLOPE * (HEIGHT ** 2 - join ** 2);
}

export function lowerPeak(fraction) {
  let low = -SLOPE * NECK, high = HEIGHT;
  for (let i = 0; i < 24; i++) {
    const peak = (low + high) / 2;
    if (lowerArea(peak) > CHAMBER_AREA * fraction) low = peak;
    else high = peak;
  }
  return (low + high) / 2;
}

function allowed(index) {
  const x = index % WIDTH, y = Math.floor(index / WIDTH);
  return Math.abs(x - CENTER) <= 1 + Math.floor(y * (CENTER - 1) / (HEIGHT - 1));
}

const chamber = Array.from({length: WIDTH * HEIGHT}, (_, i) => i).filter(allowed);
const pile = chamber.slice().sort((a, b) => {
  const score = i => (HEIGHT - 1 - Math.floor(i / WIDTH)) * 2 + Math.abs(i % WIDTH - CENTER);
  return score(a) - score(b) || a % WIDTH - b % WIDTH;
});

function drawPile(ctx, surface, indexes, x, y, unit, reverse, colors) {
  ctx.fillStyle = colors.sand;
  ctx.fill(surface);
  if (unit < 1.5) return;
  ctx.save();
  ctx.clip(surface);
  ctx.fillStyle = colors.glint;
  ctx.globalAlpha *= .48;
  ctx.beginPath();
  for (const index of indexes) {
    const column = index % WIDTH, row = Math.floor(index / WIDTH);
    for (let i = 0; i < (unit > 3.2 ? 3 : 1); i++) {
      const hash = (index * 37 + i * 41 + 17) % 97;
      const px = x + (column + .13 + hash % 13 * .058) * unit;
      const py = y + ((reverse ? HEIGHT - 1 - row : row) + .16 + hash % 17 * .045) * unit;
      const radius = Math.max(.14, unit * (.034 + hash % 7 * .006));
      ctx.moveTo(px + radius, py);
      ctx.arc(px, py, radius, 0, Math.PI * 2);
    }
  }
  ctx.fill();
  ctx.restore();
}

function drawFlow(ctx, falling, x, stem, unit, colors) {
  if (!falling.length) return;
  let first = Infinity, last = -Infinity;
  for (const grain of falling) {
    first = Math.min(first, grain.y);
    last = Math.max(last, grain.y);
  }
  const tail = Math.max(1.5, Math.min(4.5, (last + 6) * .22));
  const top = stem + Math.max(0, 4 + first - tail) * unit;
  const tip = stem + Math.max(.35, 4 + last) * unit;
  const length = tip - top;
  if (length <= 0) return;

  // Successive pulses share one centered silhouette even at minute-scale rates.
  const radius = Math.max(.36, unit * .21);
  const centerY = top + length * .56;
  const stream = new Path2D();
  stream.moveTo(x, top);
  stream.quadraticCurveTo(x + radius * 2, centerY, x, tip);
  stream.quadraticCurveTo(x - radius * 2, centerY, x, top);
  stream.closePath();

  const tone = ctx.createLinearGradient(x, top, x, tip);
  tone.addColorStop(0, "transparent");
  tone.addColorStop(.22, colors.sand);
  tone.addColorStop(.8, colors.sand);
  tone.addColorStop(1, colors.grain);
  ctx.fillStyle = tone;
  ctx.fill(stream);

  ctx.save();
  ctx.clip(stream);
  ctx.globalAlpha *= .7;
  ctx.fillStyle = colors.glint;
  ctx.beginPath();
  const seed = falling[0].step + Math.floor(last * 13);
  const count = Math.min(90, Math.ceil(length * .95));
  for (let i = 0; i < count; i++) {
    const hash = (seed * 31 + i * 73) % 97;
    const px = x + (hash / 97 - .5) * radius * 2;
    const py = top + (i + hash / 97) / count * length;
    const size = Math.max(.15, unit * (.027 + hash % 5 * .012));
    ctx.moveTo(px + size, py);
    ctx.arc(px, py, size, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.restore();
}

export function drawGlass(ctx, x, y, height, fraction, colors, frame) {
  const unit = height / (HEIGHT * 2 + 4);
  const x0 = x - WIDTH * unit / 2;
  const stem = y + HEIGHT * unit;
  const outline = new Path2D();
  outline.moveTo(x0, y);
  outline.lineTo(x0 + WIDTH * unit, y);
  outline.lineTo(x + NECK * unit, stem);
  outline.lineTo(x + NECK * unit, stem + 4 * unit);
  outline.lineTo(x0 + WIDTH * unit, y + height);
  outline.lineTo(x0, y + height);
  outline.lineTo(x - NECK * unit, stem + 4 * unit);
  outline.lineTo(x - NECK * unit, stem);
  outline.closePath();
  ctx.save();
  ctx.clip(outline);
  const upperFraction = frame ? 1 - frame.step / 10_000 : 1 - fraction;
  const lowerFraction = frame ? frame.settled_step / 10_000 : fraction;
  if (upperFraction > 0) {
    const depth = upperDepth(upperFraction) * unit;
    const area = new Path2D();
    area.rect(x0 - unit, stem - depth, (WIDTH + 2) * unit, depth);
    const texture = frame?.upper ?? chamber.slice(0, Math.ceil(chamber.length * upperFraction));
    drawPile(ctx, area, texture, x0, y, unit, true, colors);
  }
  if (lowerFraction > 0) {
    const floorTop = stem + 4 * unit;
    const peak = frame?.lower_peak ?? lowerPeak(lowerFraction);
    const area = new Path2D();
    const margin = (WIDTH / 2 + 1) * unit;
    const edgeY = floorTop + peak * unit + SLOPE * margin;
    const baseY = y + height + SLOPE * margin + unit;
    area.moveTo(x - margin, edgeY);
    area.lineTo(x, floorTop + peak * unit);
    area.lineTo(x + margin, edgeY);
    area.lineTo(x + margin, baseY);
    area.lineTo(x - margin, baseY);
    area.closePath();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0 - unit, floorTop, (WIDTH + 2) * unit, HEIGHT * unit);
    ctx.clip();
    const texture = frame?.lower ?? pile.slice(0, Math.ceil(chamber.length * lowerFraction));
    drawPile(ctx, area, texture, x0, floorTop, unit, false, colors);
    ctx.restore();
  }
  drawFlow(ctx, frame?.falling ?? [], x, stem, unit, colors);
  ctx.restore();
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = Math.max(.65, height * .0045);
  ctx.stroke(outline);
}
