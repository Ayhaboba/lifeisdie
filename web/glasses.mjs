const WIDTH = 37;
const HEIGHT = 28;
const CENTER = WIDTH >> 1;

function allowed(index) {
  const x = index % WIDTH, y = Math.floor(index / WIDTH);
  return Math.abs(x - CENTER) <= 1 + Math.floor(y * (CENTER - 1) / (HEIGHT - 1));
}

const chamber = Array.from({length: WIDTH * HEIGHT}, (_, i) => i).filter(allowed);
const pile = chamber.slice().sort((a, b) => {
  const score = i => (HEIGHT - 1 - Math.floor(i / WIDTH)) * 2 + Math.abs(i % WIDTH - CENTER);
  return score(a) - score(b) || a % WIDTH - b % WIDTH;
});

function drawPile(ctx, indexes, x, y, unit, reverse, colors) {
  // At this resolution the settled sand reads as a solid silhouette.
  const min = new Array(HEIGHT).fill(WIDTH), max = new Array(HEIGHT).fill(-1);
  for (const index of indexes) {
    const row = Math.floor(index / WIDTH), column = index % WIDTH;
    min[row] = Math.min(min[row], column);
    max[row] = Math.max(max[row], column);
  }
  const rows = [];
  for (let r = 0; r < HEIGHT; r++) {
    const row = reverse ? HEIGHT - 1 - r : r;
    if (max[row] >= min[row]) rows.push({left: min[row], right: max[row] + 1, y: r});
  }
  if (!rows.length) return;
  const surface = new Path2D();
  const first = rows[0], last = rows.at(-1);
  surface.moveTo(x + first.left * unit, y + first.y * unit);
  for (const row of rows) surface.lineTo(x + row.left * unit, y + (row.y + .5) * unit);
  surface.lineTo(x + last.left * unit, y + (last.y + 1) * unit);
  surface.lineTo(x + last.right * unit, y + (last.y + 1) * unit);
  for (let r = rows.length - 1; r >= 0; r--) {
    const row = rows[r];
    surface.lineTo(x + row.right * unit, y + (row.y + .5) * unit);
  }
  surface.lineTo(x + first.right * unit, y + first.y * unit);
  surface.closePath();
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
  const opacity = ctx.globalAlpha;
  for (const grain of falling) {
    const px = x + (grain.x - WIDTH / 2) * unit;
    const py = stem + (4 + grain.y) * unit;
    const streamWidth = Math.max(.75, unit * .2);
    const trail = Math.max(2, Math.min(20, unit * (grain.y + 6) * .28));
    const gradient = ctx.createLinearGradient(0, py - trail, 0, py);
    gradient.addColorStop(0, "transparent");
    gradient.addColorStop(.64, colors.grain);
    gradient.addColorStop(1, colors.sand);
    ctx.fillStyle = gradient;
    ctx.globalAlpha = opacity * .85;
    ctx.fillRect(px - streamWidth / 2, py - trail, streamWidth, trail);
    ctx.fillStyle = colors.sand;
    ctx.globalAlpha = opacity;
    ctx.beginPath();
    for (let speck = 0; speck < 18; speck++) {
      const hash = (grain.step * 31 + speck * 73) % 97;
      const spread = Math.max(.4, Math.min(1.6, (grain.y + 6) / 18));
      const sx = px + (hash / 97 - .5) * unit * spread;
      const sy = py - trail * (speck / 18) + ((hash % 7) - 3) * unit * .14;
      const r = Math.max(.18, unit * (.035 + hash % 5 * .023));
      ctx.moveTo(sx + r, sy);
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
    }
    ctx.fill();
  }
  ctx.globalAlpha = opacity;
}

export function drawGlass(ctx, x, y, height, fraction, colors, frame) {
  const unit = height / (HEIGHT * 2 + 4);
  const x0 = x - WIDTH * unit / 2;
  const stem = y + HEIGHT * unit;
  const outline = new Path2D();
  outline.moveTo(x0, y);
  outline.lineTo(x0 + WIDTH * unit, y);
  outline.lineTo(x + 1.4 * unit, stem);
  outline.lineTo(x + 1.4 * unit, stem + 4 * unit);
  outline.lineTo(x0 + WIDTH * unit, y + height);
  outline.lineTo(x0, y + height);
  outline.lineTo(x - 1.4 * unit, stem + 4 * unit);
  outline.lineTo(x - 1.4 * unit, stem);
  outline.closePath();
  ctx.save();
  ctx.clip(outline);
  const amount = Math.floor(chamber.length * fraction);
  drawPile(ctx, frame?.upper ?? chamber.slice(0, chamber.length - amount), x0, y, unit, true, colors);
  drawPile(ctx, frame?.lower ?? pile.slice(0, amount), x0, stem + 4 * unit, unit, false, colors);
  drawFlow(ctx, frame?.falling ?? [], x, stem, unit, colors);
  ctx.restore();
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = Math.max(.65, height * .0045);
  ctx.stroke(outline);
}
