export class Camera {
  x = 0;
  y = 0;
  scale = 1;
  horizontal = 1;
  width = 0;
  height = 0;
  baseX = 1;
  baseY = 1;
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
    this.baseX = Math.max(1, width - margin * 2);
    this.baseY = Math.max(1, height - margin * 2);
    this.stop();
    if (center) this.#keepAt(center, { x: width / 2, y: height / 2 });
  }

  get center() {
    return this.worldAt(this.width / 2, this.height / 2);
  }

  worldAt(x, y) {
    return {
      x: (x - this.x) / (this.baseX * this.scale * this.horizontal),
      y: (y - this.y) / (this.baseY * this.scale)
    };
  }

  project(item) {
    const horizontalScale = this.baseX * this.scale * this.horizontal;
    const verticalScale = this.baseY * this.scale;
    return {
      x: this.x + item.x * horizontalScale,
      y: this.y + item.y * verticalScale,
      width: item.width * horizontalScale,
      height: item.height * verticalScale
    };
  }

  zoomAt(x, y, delta, smallest) {
    const previous = this.#wheel?.goal ?? this.scale;
    const maximum = Math.max(1 / smallest.height, 1 / (smallest.width * this.horizontal)) * 1.65;
    const goal = Math.max(.53, Math.min(maximum, previous * Math.exp(delta)));
    this.#flight = null;
    this.#wheel = { world: this.worldAt(x, y), screen: { x, y }, goal };
  }

  focus(item, time, animated) {
    this.stop();
    const scale = 1 / item.height;
    const horizontal = item.height / item.width;
    const center = { x: item.x + item.width / 2, y: item.y + item.height / 2 };
    if (animated) {
      this.#flight = {
        from: { center: this.center, scale: this.scale, horizontal: this.horizontal },
        target: { center, scale, horizontal },
        start: time
      };
    } else {
      this.scale = scale;
      this.horizontal = horizontal;
      this.#keepAt(center, { x: this.width / 2, y: this.height / 2 });
    }
  }

  update(time, reduceMotion) {
    if (this.#wheel) {
      const { world, screen, goal } = this.#wheel;
      const diff = Math.log(goal / this.scale);
      this.scale = reduceMotion || Math.abs(diff) < .001 ? goal : this.scale * Math.exp(diff * .21);
      this.#keepAt(world, screen);
      if (this.scale === goal) this.#wheel = null;
    }
    if (!this.#flight) return;
    const { from, target, start } = this.#flight;
    const fraction = reduceMotion ? 1 : Math.max(0, Math.min(1, (time - start) / 380));
    const eased = 1 - (1 - fraction) ** 3;
    this.scale = from.scale * (target.scale / from.scale) ** eased;
    this.horizontal = from.horizontal * (target.horizontal / from.horizontal) ** eased;
    this.#keepAt({
      x: from.center.x + (target.center.x - from.center.x) * eased,
      y: from.center.y + (target.center.y - from.center.y) * eased
    }, { x: this.width / 2, y: this.height / 2 });
    if (fraction === 1) this.#flight = null;
  }

  pan(dx, dy) {
    this.stop();
    const projectedWidth = this.baseX * this.scale * this.horizontal;
    const projectedHeight = this.baseY * this.scale;
    this.x = Math.min(this.width - 30, Math.max(30 - projectedWidth, this.x + dx));
    this.y = Math.min(this.height - 30, Math.max(30 - projectedHeight, this.y + dy));
  }

  stop() {
    this.#wheel = this.#flight = null;
  }

  #keepAt(world, screen) {
    this.x = screen.x - world.x * this.baseX * this.scale * this.horizontal;
    this.y = screen.y - world.y * this.baseY * this.scale;
  }
}
