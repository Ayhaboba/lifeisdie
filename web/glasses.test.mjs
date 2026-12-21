import assert from "node:assert/strict";
import test from "node:test";
import { lowerArea, lowerPeak, upperDepth } from "./glasses.mjs";

test("the sand surface preserves the requested chamber area", () => {
  const total = lowerArea(-.58 * 1.4);
  const wallSlope = (37 / 2 - 1.4) / 28;
  for (const fraction of [0, .05, .5, .8516, 1]) {
    const depth = upperDepth(1 - fraction);
    const upperArea = 2 * 1.4 * depth + wallSlope * depth ** 2;
    const lower = lowerArea(lowerPeak(fraction));
    assert.ok(Math.abs(lower / total - fraction) < 1e-6);
    assert.ok(Math.abs((upperArea + lower) / total - 1) < 1e-6);
  }
});
