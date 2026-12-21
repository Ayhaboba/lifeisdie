import Calendar from "./calendar.mjs";

function node(period, x, y, width, height, parent = null) {
  return { ...period, x, y, width, height, parent, children: null };
}

export function childrenOf(parent) {
  if (parent.children !== null) return parent.children;
  const items = Calendar.next(parent);
  if (!items.length) return (parent.children = []);
  const aspect = 1.6 * parent.width / parent.height;
  let columns = Math.max(1, Math.min(items.length, Math.ceil(Math.sqrt(items.length * .85 * aspect))));
  if (parent.unit === 4) columns = 6;
  if (parent.unit >= 5 && items.length === 60) columns = aspect >= .9 ? 10 : 6;
  const rows = Math.ceil(items.length / columns);
  // A fixed inset leaves room for a parent's label at every zoom level.
  const padX = parent.width * .012;
  const header = parent.height * (parent.unit < 5 ? .062 : .125);
  const footer = parent.height * .012;
  const width = (parent.width - padX * 2) / columns;
  const height = (parent.height - header - footer) / rows;
  parent.children = items.map((item, index) => node(
    item, parent.x + padX + index % columns * width,
    parent.y + header + Math.floor(index / columns) * height, width, height, parent
  ));
  return parent.children;
}

export function atTime(root, unit, time) {
  let item = root;
  while (item.unit < unit) {
    const child = childrenOf(item).find(period => time >= period.left && time < period.right);
    if (!child) break;
    item = child;
  }
  return item;
}

export function ancestors(item) {
  const result = [];
  for (let cursor = item; cursor; cursor = cursor.parent) result.unshift(cursor);
  return result;
}

export function makeRoot(time) {
  return node(Calendar.century(time), 0, 0, 1, 1);
}

export function contains(rectangle, { x, y }) {
  return x >= rectangle.x && y >= rectangle.y &&
    x < rectangle.x + rectangle.width && y < rectangle.y + rectangle.height;
}
