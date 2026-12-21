const WIDTH = 37;
const HEIGHT = 28;
const NECK = 1.4;
const STEM = 4;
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

let glassShape;
const textures = new Map();
function outline() {
  const roof = -HEIGHT - STEM;
  const edge = WIDTH / 2;
  const path = new Path2D();
  path.moveTo(-edge, roof);
  path.lineTo(edge, roof);
  path.lineTo(NECK, -STEM);
  path.lineTo(NECK, 0);
  path.lineTo(edge, HEIGHT);
  path.lineTo(-edge, HEIGHT);
  path.lineTo(-NECK, 0);
  path.lineTo(-NECK, -STEM);
  path.closePath();
  return path;
}

function sandTexture(color) {
  if (textures.has(color)) return textures.get(color);
  const scale = 12;
  const bitmap = new OffscreenCanvas(WIDTH * scale, (STEM + 2 * HEIGHT) * scale);
  const ctx = bitmap.getContext("2d");
  ctx.translate(WIDTH * scale / 2, (STEM + HEIGHT) * scale);
  ctx.scale(scale, scale);
  const path = new Path2D();
  for (let row = 0; row < 92; row++) {
    for (let col = 0; col < 58; col++) {
      const hash = (row * 67 + col * 103 + row * col * 31) % 97;
      const x = -WIDTH / 2 + (col + hash / 97) * WIDTH / 58;
      const y = -STEM - HEIGHT + (row + (hash * 7 % 97) / 97) * (STEM + 2 * HEIGHT) / 92;
      const radius = .045 + hash % 9 * .009;
      path.moveTo(x + radius, y);
      path.arc(x, y, radius, 0, Math.PI * 2);
    }
  }
  ctx.fillStyle = color;
  ctx.fill(path);
  textures.set(color, bitmap);
  return bitmap;
}

function drawReservoir(ctx, surface, colors, unit) {
  ctx.fillStyle = colors.sand;
  ctx.fill(surface);
  if (unit < 1.1) return;
  ctx.save();
  ctx.clip(surface);
  ctx.globalAlpha = .32;
  ctx.drawImage(sandTexture(colors.glint), -WIDTH / 2, -STEM - HEIGHT, WIDTH, STEM + 2 * HEIGHT);
  ctx.restore();
}

function drawBed(ctx, peak, colors, unit) {
  const width = WIDTH / 2;
  const rim = peak + SLOPE * width;
  const base = HEIGHT + rim + 1;
  const surface = new Path2D();
  surface.moveTo(-width, rim);
  surface.lineTo(0, peak);
  surface.lineTo(width, rim);
  surface.lineTo(width, base);
  surface.lineTo(-width, base);
  surface.closePath();
  ctx.save();
  ctx.beginPath();
  ctx.rect(-width, 0, WIDTH, HEIGHT);
  ctx.clip();
  drawReservoir(ctx, surface, colors, unit);
  ctx.restore();
}

export function streamSegments(points, peak) {
  const flight = points.filter(({x, y}) => Math.abs(x) <= .63 && y <= peak + .5)
    .sort((a, b) => a.y - b.y);
  const segments = [];
  let previous = null;
  for (const point of flight) {
    if (!previous || point.y - previous.y > 1.8 || Math.abs(point.x - previous.x) > .4) {
      segments.push([]);
      if (point.y <= -STEM + 1.25) segments.at(-1).push({x: 0, y: -STEM});
    }
    segments.at(-1).push(point);
    previous = point;
  }
  return segments;
}

function drawStream(ctx, frame, peak, colors, unit) {
  const {particles, previous, blend = 1} = frame;
  const points = particles.map(([id, x, y, radius]) => {
    const past = previous?.get(id);
    return {
      x: past ? past[1] + (x - past[1]) * blend : x,
      y: past ? past[2] + (y - past[2]) * blend : y,
      radius
    };
  });

  ctx.strokeStyle = colors.sand;
  ctx.lineWidth = Math.max(.29, .75 / unit);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const segment of streamSegments(points, peak)) {
    const [first, ...rest] = segment;
    ctx.moveTo(first.x, first.y);
    for (const point of rest) ctx.lineTo(point.x, point.y);
  }
  ctx.stroke();

  ctx.fillStyle = colors.sand;
  ctx.beginPath();
  for (const {x, y, radius} of points) {
    ctx.moveTo(x + radius, y);
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  }
  ctx.fill();
}

export function drawGlass(ctx, x, y, height, fraction, colors, frame) {
  const unit = height / (HEIGHT * 2 + STEM);
  const upper = 1 - (frame ? frame.step / 10_000 : fraction);
  const lower = frame ? frame.settled_step / 10_000 : fraction;
  const peak = frame?.bed_peak ?? lowerPeak(lower);
  glassShape ??= outline();
  ctx.save();
  ctx.translate(x, y + (HEIGHT + STEM) * unit);
  ctx.scale(unit, unit);
  ctx.save();
  ctx.clip(glassShape);
  if (upper > 0) {
    const depth = upperDepth(upper);
    const surface = new Path2D();
    surface.rect(-WIDTH / 2, -STEM - depth, WIDTH, depth);
    drawReservoir(ctx, surface, colors, unit);
  }
  if (lower > 0) drawBed(ctx, peak, colors, unit);
  if (frame?.particles.length) drawStream(ctx, frame, peak, colors, unit);
  ctx.restore();
  ctx.strokeStyle = colors["glass-edge"];
  ctx.lineWidth = Math.max(.78 / unit, .17);
  ctx.lineJoin = "round";
  ctx.stroke(glassShape);
  ctx.restore();
}
