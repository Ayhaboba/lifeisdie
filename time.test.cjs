"use strict";

process.env.TZ = "Europe/Berlin";
const test = require("node:test");
const assert = require("node:assert/strict");
const time = require("./time.js");

test("month follows actual leap-day boundaries", () => {
  const [left, right] = time.bounds("month", +new Date(2024, 1, 29));
  const parts = time.split("month", left, right);
  assert.equal(parts.length, 29);
  assert.equal(parts.at(-1).end, right);
  assert.equal(time.fraction(left, left, right), 0);
  assert.equal(time.fraction(right + 1, left, right), 1);
});

test("calendar days partition into 23 or 25 hours when clocks change", () => {
  for (const [month, day, expected] of [[2, 31, 23], [9, 27, 25]]) {
    const [left, right] = time.bounds("day", +new Date(2024, month, day, 12));
    const hours = time.split("day", left, right);
    assert.equal(hours.length, expected);
    assert.equal(hours.at(-1).end, right);
    hours.forEach((item, index) => {
      assert.deepEqual(time.bounds("hour", item.start), [item.start, item.end]);
      if (index) assert.equal(item.start, hours[index - 1].end);
    });
  }
});

test("ISO week crosses the new year and starts on Monday", () => {
  const [left, right] = time.bounds("week", +new Date(2021, 0, 1));
  assert.equal(new Date(left).getDay(), 1);
  assert.equal(time.title("week", left), "Неделя 53 · 2020");
  assert.equal(time.split("week", left, right).length, 7);
});

test("a half-hour clock shift preserves the actual hour partitions", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "Australia/Lord_Howe";
    for (const [month, day, duration] of [[3, 7, 24.5], [9, 6, 23.5]]) {
      const [left, right] = time.bounds("day", +new Date(2024, month, day, 12));
      const hours = time.split("day", left, right);
      assert.equal((right - left) / 3_600_000, duration);
      assert.equal(hours.at(-1).end, right);
      assert.equal(hours.filter(part => part.end - part.start === 1_800_000).length, 1);
      hours.forEach(part => {
        assert.deepEqual(time.bounds("hour", part.start), [part.start, part.end]);
      });
    }
  } finally {
    process.env.TZ = previous;
  }
});

test("a second splits into 1000 selectable milliseconds", () => {
  const [left, right] = time.bounds("second", +new Date(2024, 1, 29, 12));
  assert.equal(time.split("second", left, right).length, 1000);
  assert.deepEqual(time.bounds("millisecond", right - 1), [right - 1, right]);
});

test("finite horizon preserves ancient years and real millennium boundaries", () => {
  assert.equal(new Date(time.min).getFullYear(), 1);
  assert.equal(new Date(time.max).getFullYear(), 9001);
  const times = time.split("infinity", time.min, time.max);
  assert.equal(times.length, 9);
  assert.equal(new Date(times[1].start).getFullYear(), 1001);
  assert.equal(times.at(-1).end, time.max);
});

test("calendar age clamps a February 29 anniversary", () => {
  const birth = +new Date(2000, 1, 29, 12);
  assert.equal(time.age(birth, +new Date(2025, 1, 28, 12)), "25 лет · 0 месяцев · 0 дней");
});

test("a ten-year horizon is a fixed calendar date and clamps leap days", () => {
  const start = +new Date(2024, 1, 29, 16, 45);
  assert.equal(time.addCalendarYears(start, 10), +new Date(2034, 1, 28));
  assert.equal(time.addCalendarYears(start, 4), +new Date(2028, 1, 29));
});
