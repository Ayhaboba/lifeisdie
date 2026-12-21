import Calendar from "./calendar.mjs";

function node(period, x, y, width, height, parent = null) {
  return { ...period, x, y, width, height, parent, children: null };
}

export function childrenOf(parent) {
  if (parent.children !== null) return parent.children;
  const items = Calendar.next(parent);
  if (!items.length) return (parent.children = []);
  const columns = Math.ceil(Math.sqrt(items.length));
  const rows = Math.ceil(items.length / columns);
  // A fixed inset leaves room for a parent's label at every zoom level.
  const padX = parent.width * .012;
  const header = parent.height * (parent.unit < 5 ? .062 : .125);
  const footer = parent.height * .012;
  const innerHeight = parent.height - header - footer;
  const side = Math.min((parent.width - padX * 2) / columns, innerHeight / rows);
  const top = parent.y + header + (innerHeight - rows * side) / 2;
  parent.children = items.map((item, index) => {
    const row = Math.floor(index / columns);
    const countInRow = Math.min(columns, items.length - row * columns);
    const left = parent.x + (parent.width - countInRow * side) / 2;
    return node(item, left + index % columns * side, top + row * side, side, side, parent);
  });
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
