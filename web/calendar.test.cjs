"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const Calendar = require("./calendar.js");

function descend(period, scale, time) {
  while (period.unit < scale) {
    period = Calendar.next(period).find(item => time >= item.left && time < item.right);
  }
  return period;
}

test("a century contains ten adjacent decades of ten years each", () => {
  const instant = +new Date(2026, 11, 21, 12);
  const century = Calendar.century(instant);
  const decades = Calendar.next(century);
  assert.equal(century.label, "2001–2100");
  assert.equal(decades.length, 10);
  assert.equal(decades[0].left, century.left);
  assert.equal(decades.at(-1).right, century.right);
  decades.forEach((decade, index) => {
    assert.equal(Calendar.next(decade).length, 10);
    if (index) assert.equal(decade.left, decades[index - 1].right);
  });
});

test("current time can be reached through all eight scales", () => {
  const instant = +new Date(2026, 11, 21, 12, 14, 15, 235);
  const century = Calendar.century(instant);
  const second = descend(century, 7, instant);
  assert.equal(second.unit, 7);
  assert.equal(instant - second.left, 235);
  assert.equal(second.right - second.left, 1000);
  assert.deepEqual(Calendar.next(second), []);
});

test("clock changes partition the day into real hours", () => {
  const prior = process.env.TZ;
  try {
    process.env.TZ = "Europe/Berlin";
    for (const [month, day, expected] of [[2, 31, 23], [9, 27, 25]]) {
      const instant = +new Date(2024, month, day, 12);
      const period = descend(Calendar.century(instant), 4, instant);
      const hours = Calendar.next(period);
      assert.equal(hours.length, expected);
      assert.equal(hours[0].left, period.left);
      assert.equal(hours.at(-1).right, period.right);
      hours.forEach((hour, index) => {
        if (index) assert.equal(hour.left, hours[index - 1].right);
      });
    }
  } finally {
    if (prior === undefined) delete process.env.TZ;
    else process.env.TZ = prior;
  }
});
