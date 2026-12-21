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

export function drawGlass(ctx, x, y, height, fraction, colors, frame) {
  const unit = height / (HEIGHT * 2 + 4);
  const x0 = x - WIDTH * unit / 2;
  const stem = y + HEIGHT * unit;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x0 + WIDTH * unit, y);
  ctx.lineTo(x + 1.4 * unit, stem);
  ctx.lineTo(x + 1.4 * unit, stem + 4 * unit);
  ctx.lineTo(x0 + WIDTH * unit, y + height);
  ctx.lineTo(x0, y + height);
  ctx.lineTo(x - 1.4 * unit, stem + 4 * unit);
  ctx.lineTo(x - 1.4 * unit, stem);
  ctx.closePath();
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = Math.max(.55, height * .013);
  ctx.stroke();
  const amount = Math.floor(chamber.length * fraction);
  const upper = frame?.upper ?? chamber.slice(0, chamber.length - amount);
  const lower = frame?.lower ?? pile.slice(0, amount);
  ctx.fillStyle = colors.sand;
  for (const index of upper) {
    ctx.fillRect(x0 + index % WIDTH * unit, y + (HEIGHT - 1 - Math.floor(index / WIDTH)) * unit, unit * .87, unit * .87);
  }
  ctx.fillStyle = colors.grain;
  for (const index of lower) {
    ctx.fillRect(x0 + index % WIDTH * unit, stem + (4 + Math.floor(index / WIDTH)) * unit, unit * .87, unit * .87);
  }
  if (frame && fraction > 0 && fraction < 1) {
    ctx.fillRect(x - unit * .45, stem + (frame.elapsed_ms % 128) / 32 * unit, unit * .9, unit * .9);
  }
}
