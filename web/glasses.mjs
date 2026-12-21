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

function drawPile(ctx, surface, indexes, x, y, unit, reverse, colors, stride) {
  ctx.fillStyle = colors.sand;
  ctx.fill(surface);
  if (unit < 1.5) return;
  ctx.save();
  ctx.clip(surface);
  ctx.fillStyle = colors.glint;
  ctx.globalAlpha *= .48;
  ctx.beginPath();
  for (let position = 0; position < indexes.length; position += stride) {
    const index = indexes[position];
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

function drawParticles(ctx, frame, x, floorTop, unit, colors, pileTop = null) {
  // The coordinates come from Rapier's dynamic bodies, including bodies
  // constrained by the glass and by grains that have already landed.
  const paths = [new Path2D(), new Path2D(), new Path2D()];
  const { particles, previous, blend = 1 } = frame;
  particles.forEach(([id, px, py, radius]) => {
    if (pileTop !== null && radius >= .3 && (py < -4 || py > pileTop - radius)) return;
    const prior = previous?.get(id);
    const sx = prior ? prior[1] + (px - prior[1]) * blend : px;
    const sy = prior ? prior[2] + (py - prior[2]) * blend : py;
    const centerX = x + sx * unit;
    const centerY = floorTop + sy * unit;
    const rendered = radius * unit * (radius < .3 ? 1 : 1.12);
    const path = paths[radius < .3 ? 0 : id % 7 === 0 ? 2 : 1];
    path.moveTo(centerX + rendered, centerY);
    path.arc(centerX, centerY, rendered, 0, Math.PI * 2);
  });
  for (const [index, color] of [colors.grain, colors.sand, colors.grain].entries()) {
    ctx.fillStyle = color;
    ctx.fill(paths[index]);
  }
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
  const compact = height < 145;
  if (frame && !compact) {
    drawParticles(ctx, frame, x, stem + 4 * unit, unit, colors);
  } else {
    const stride = compact ? 5 : 1;
    const upperFraction = 1 - fraction;
    const lowerFraction = fraction;
    if (upperFraction > 0) {
      const depth = upperDepth(upperFraction) * unit;
      const area = new Path2D();
      area.rect(x0 - unit, stem - depth, (WIDTH + 2) * unit, depth);
      const texture = chamber.slice(0, Math.ceil(chamber.length * upperFraction));
      drawPile(ctx, area, texture, x0, y, unit, true, colors, stride);
    }
    const peak = lowerFraction > 0 ? lowerPeak(lowerFraction) : HEIGHT;
    if (lowerFraction > 0) {
      const floorTop = stem + 4 * unit;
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
      const texture = pile.slice(0, Math.ceil(chamber.length * lowerFraction));
      drawPile(ctx, area, texture, x0, floorTop, unit, false, colors, stride);
      ctx.restore();
    }
    if (frame) drawParticles(ctx, frame, x, stem + 4 * unit, unit, colors, peak);
  }
  ctx.restore();
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = Math.max(.65, height * .0045);
  ctx.stroke(outline);
}
