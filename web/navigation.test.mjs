import assert from "node:assert/strict";
import test from "node:test";

import { Camera } from "./camera.mjs";
import { atTime, childrenOf, contains, makeRoot } from "./layout.mjs";
import { paintGrid } from "./renderer.mjs";
import { childPresentation } from "./transitions.mjs";

const time = +new Date(2026, 11, 21, 14, 36);

test("nested squares stay inside their parents and follow chronological order", () => {
  const root = makeRoot(time);
  for (let unit = 0; unit < 7; unit++) {
    const parent = atTime(root, unit, time);
    for (const [i, child] of childrenOf(parent).entries()) {
      assert.equal(child.parent, parent);
      assert.equal(child.width, child.height);
      assert.ok(contains(parent, { x: child.x, y: child.y }));
      assert.ok(child.x + child.width <= parent.x + parent.width);
      assert.ok(child.y + child.height <= parent.y + parent.height);
      if (i) assert.equal(child.left, parent.children[i - 1].right);
    }
  }
});

test("wheel holds a stationary world coordinate throughout zoom and reverse zoom", () => {
  const root = makeRoot(time);
  const camera = new Camera();
  camera.resize(1366, 790);
  camera.focus(atTime(root, 4, time), 0, false);
  const point = [621.75, 384.5];
  const anchor = camera.worldAt(...point);
  const initialScale = camera.scale;
  const smallest = atTime(root, 7, time);
  for (const delta of [1.4, -1.4]) {
    camera.zoomAt(...point, delta, smallest);
    for (let frame = 0; camera.moving && frame < 100; frame++) {
      camera.update(frame * 16, false);
      const world = camera.worldAt(...point);
      assert.ok(Math.abs(world.x - anchor.x) < 1e-10);
      assert.ok(Math.abs(world.y - anchor.y) < 1e-10);
    }
    assert.equal(camera.moving, false);
  }
  assert.ok(Math.abs(camera.scale - initialScale) < 1e-10);
});

test("the three presentations differ at the same projected size", () => {
  const viewport = { side: 700 };
  const box = { width: 400, height: 280 };
  const child = { width: 16, height: 12 };
  const reveal = childPresentation("reveal", box, child, viewport);
  const frame = childPresentation("frame", box, child, viewport);
  const focus = childPresentation("focus", box, child, viewport);
  assert.ok(reveal.alpha > 0 && reveal.alpha < 1);
  assert.equal(reveal.aperture, 1);
  assert.ok(frame.aperture > 0 && frame.aperture < 1);
  assert.ok(focus.alpha < reveal.alpha);
  assert.deepEqual(childPresentation("frame", box, child, viewport, true), { alpha: 1, aperture: 1 });
});

test("every child square is fully visible when a period has been opened", () => {
  const root = makeRoot(time);
  const camera = new Camera();
  const ctx = new Proxy({}, { get: (_, property) => property === "globalAlpha" ? 1 : () => {} });
  for (const [width, height] of [[1366, 790], [360, 710]]) {
    camera.resize(width, height);
    for (let unit = 0; unit < 8; unit++) {
      const active = atTime(root, unit, time);
      camera.focus(active, 0, false);
      for (const transition of ["reveal", "frame", "focus"]) {
        const hits = paintGrid({
          ctx, camera, ratio: 1, root: active, active, time, colors: {}, borderMode: "gaps", transition
        });
        const expected = childrenOf(active);
        assert.deepEqual(hits.map(hit => hit.item), expected);
        for (const { item, box } of hits) {
          const projected = camera.project(item);
          assert.ok(Math.abs(projected.width - box.width) < 1e-8);
          assert.ok(Math.abs(projected.height - box.height) < 1e-8);
          assert.equal(projected.width, projected.height);
        }
      }
    }
  }
});
