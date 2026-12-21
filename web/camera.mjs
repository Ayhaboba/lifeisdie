export class Camera {
  x = 0;
  y = 0;
  scale = 1;
  width = 0;
  height = 0;
  side = 1;
  #wheel = null;
  #flight = null;

  get moving() {
    return Boolean(this.#wheel || this.#flight);
  }

  resize(width, height) {
    if (width === this.width && height === this.height) return;
    const center = this.width ? this.center : null;
    const margin = width < 620 ? 13 : 24;
    this.width = width;
    this.height = height;
    this.side = Math.max(1, Math.min(width, height) - margin * 2);
    this.stop();
    if (center) this.#keepAt(center, { x: width / 2, y: height / 2 });
  }

  get center() {
    return this.worldAt(this.width / 2, this.height / 2);
  }

  worldAt(x, y) {
    return {
      x: (x - this.x) / (this.side * this.scale),
      y: (y - this.y) / (this.side * this.scale)
    };
  }

  project(item) {
    const relativeScale = this.side * this.scale;
    return {
      x: this.x + item.x * relativeScale,
      y: this.y + item.y * relativeScale,
      width: item.width * relativeScale,
      height: item.height * relativeScale
    };
  }

  zoomAt(x, y, delta, smallest) {
    const previous = this.#wheel?.goal ?? this.scale;
    const maximum = 1.65 / smallest.width;
    const goal = Math.max(.53, Math.min(maximum, previous * Math.exp(delta)));
    this.#flight = null;
    this.#wheel = { world: this.worldAt(x, y), screen: { x, y }, goal };
  }

  focus(item, time, animated) {
    this.stop();
    const scale = 1 / item.height;
    const center = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
    if (animated) {
      this.#flight = {
        from: { center: this.center, scale: this.scale },
        target: { center, scale },
        start: time
      };
    } else {
      this.scale = scale;
      this.#keepAt(center, { x: this.width / 2, y: this.height / 2 });
    }
  }

  update(time, reduceMotion) {
    if (this.#wheel) {
      const { world, screen, goal } = this.#wheel;
      const diff = Math.log(goal / this.scale);
      this.scale = reduceMotion || Math.abs(diff) < .004 ? goal : this.scale * Math.exp(diff * .25);
      this.#keepAt(world, screen);
      if (this.scale === goal) this.#wheel = null;
    }
    if (!this.#flight) return;
    const { from, target, start } = this.#flight;
    const fraction = reduceMotion ? 1 : Math.max(0, Math.min(1, (time - start) / 380));
    const eased = 1 - (1 - fraction) ** 3;
    this.scale = from.scale * (target.scale / from.scale) ** eased;
    this.#keepAt({
      x: from.center.x + (target.center.x - from.center.x) * eased,
      y: from.center.y + (target.center.y - from.center.y) * eased
    }, { x: this.width / 2, y: this.height / 2 });
    if (fraction === 1) this.#flight = null;
  }

  pan(dx, dy) {
    this.stop();
    const projectedSize = this.side * this.scale;
    this.x = Math.min(this.width - 30, Math.max(30 - projectedSize, this.x + dx));
    this.y = Math.min(this.height - 30, Math.max(30 - projectedSize, this.y + dy));
  }

  stop() {
    this.#wheel = this.#flight = null;
  }

  #keepAt(world, screen) {
    this.x = screen.x - world.x * this.side * this.scale;
    this.y = screen.y - world.y * this.side * this.scale;
  }
}
