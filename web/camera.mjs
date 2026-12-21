export class Camera {
  x = 0;
  y = 0;
  scale = 1;
  width = 0;
  height = 0;
  columns = 1;
  rows = 1;
  #movement = null;

  get moving() { return Boolean(this.#movement); }

  resize(width, height) {
    const center = this.point(this.width / 2, this.height / 2);
    const atOverview = this.scale <= this.minimum * 1.01;
    this.width = width;
    this.height = height;
    if (atOverview) this.overview(false);
    else this.#anchor(center, {x: width / 2, y: height / 2});
  }

  get minimum() {
    const margin = this.width < 600 ? 20 : 54;
    return Math.max(.001, Math.min((this.width - margin) / this.columns, (this.height - margin) / this.rows));
  }

  get dayScale() {
    return Math.max(this.minimum, Math.min(this.width, this.height) * .87);
  }

  get maximum() { return this.dayScale * 40_000; }

  point(x, y) { return {x: (x - this.x) / this.scale, y: (y - this.y) / this.scale}; }

  project(box) {
    return { x: this.x + box.x * this.scale, y: this.y + box.y * this.scale, size: box.size * this.scale };
  }

  overview(animated = true) {
    this.focus({x: this.columns / 2, y: this.rows / 2}, this.minimum, animated);
  }

  focus(world, scale, animated = true) {
    const screen = { x: this.width / 2, y: this.height / 2 };
    this.#movement = { kind: "focus", scale, world, screen };
    if (!animated) {
      this.scale = scale;
      this.#anchor(world, screen);
      this.#movement = null;
    }
  }

  zoom(x, y, factor) {
    const previous = this.#movement?.kind === "zoom" ? this.#movement.scale : this.scale;
    const scale = Math.min(this.maximum, Math.max(this.minimum, previous * factor));
    this.#movement = { kind: "zoom", scale, world: this.point(x, y), screen: {x, y} };
  }

  pan(x, y) {
    this.#movement = null;
    this.x = Math.min(this.width - 32, Math.max(32 - this.columns * this.scale, this.x + x));
    this.y = Math.min(this.height - 32, Math.max(32 - this.rows * this.scale, this.y + y));
  }

  advance(reducedMotion) {
    if (!this.#movement) return;
    const { kind, scale, world, screen } = this.#movement;
    const center = this.point(screen.x, screen.y);
    const diff = Math.log(scale / this.scale);
    const done = reducedMotion || Math.abs(diff) < .004;
    this.scale = done ? scale : this.scale * Math.exp(diff * .25);
    if (kind === "focus" && !done) {
      this.#anchor({x: center.x + (world.x - center.x) * .28, y: center.y + (world.y - center.y) * .28}, screen);
    } else {
      this.#anchor(world, screen);
    }
    if (done) {
      this.#movement = null;
      if (kind === "zoom" && this.scale <= this.minimum * 1.001) this.overview(false);
    }
  }

  #anchor(world, screen) {
    this.x = screen.x - world.x * this.scale;
    this.y = screen.y - world.y * this.scale;
  }
}
