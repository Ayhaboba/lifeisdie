import assert from "node:assert/strict";
import test from "node:test";
import { civilDay, dayPeriod, dayLabel, elapsed, minuteCount, minutePeriod, parseDate, percentageStep, rangeLabel, valueLabel } from "./calendar.mjs";
import { minuteLayout, dayBox, minuteBox, subLayout, targetAt } from "./renderer.mjs";
import { Camera } from "./camera.mjs";

test("arbitrary inclusive date ranges preserve calendar boundaries", () => {
  const first = parseDate("1996-02-28"), last = parseDate("1996-03-01");
  assert.equal(last - first + 1, 3);
  assert.equal(parseDate("1995-02-29"), null);
  assert.equal(dayLabel(first + 1), "29 февр. 1996 г.");
  assert.equal(civilDay(dayPeriod(last).start), last);
});

test("normal and daylight-saving days contain every real minute", () => {
  const prior = process.env.TZ;
  try {
    process.env.TZ = "Europe/Berlin";
    for (const [date, count] of [["2024-03-30", 1440], ["2024-03-31", 1380], ["2024-10-27", 1500]]) {
      const day = dayPeriod(parseDate(date));
      assert.equal(minuteCount(day), count);
      assert.equal(minutePeriod(day, 0).start, day.start);
      assert.equal(minutePeriod(day, count - 1).end, day.end);
      assert.equal(minutePeriod(day, count - 1).number, count);
    }
  } finally {
    if (prior === undefined) delete process.env.TZ;
    else process.env.TZ = prior;
  }
});

test("time progress tracks milliseconds and renders percentage or duration", () => {
  const period = {start: 10_000, end: 70_000};
  assert.equal(elapsed(period, 12_345), 2345);
  assert.equal(percentageStep(period, 70_100), 10_000);
  assert.equal(valueLabel(period, 32_000, "percent", true), "36,66%");
  assert.equal(valueLabel(period, 32_000, "units", true), "22 из 60 с");
});

test("the hundredth displayed agrees with the exact animation threshold", () => {
  const period = {start: 20_000, end: 10_020_000};
  assert.equal(percentageStep(period, period.start + 2_986_999), 2986);
  assert.equal(valueLabel(period, period.start + 2_986_999, "percent"), "29,86%");
  assert.equal(percentageStep(period, period.start + 2_989_000), 2989);
  const long = {start: 0, end: 315_537_811_200_000};
  assert.equal(percentageStep(long, long.end - 1), 9999);
});

test("all minute squares stay inside the same day and can be individually selected", () => {
  const first = parseDate("2026-12-21"), total = 90, last = first + total - 1;
  const camera = new Camera();
  camera.columns = 12;
  camera.rows = Math.ceil(total / camera.columns);
  camera.resize(1220, 900);
  camera.overview(false);
  assert.ok(camera.x >= 0 && camera.x + camera.columns * camera.scale <= camera.width);
  assert.ok(camera.y >= 0 && camera.y + camera.rows * camera.scale <= camera.height);
  const day = dayPeriod(first + 3);
  const owner = dayBox(3, camera.columns);
  const layout = minuteLayout(day);
  assert.equal(layout.count, 1440);
  camera.focus({x: owner.x + .5, y: owner.y + .5}, 730, false);
  for (const index of [0, 27, 1439]) {
    const box = minuteBox(owner, layout, index);
    assert.ok(box.x >= owner.x && box.y >= owner.y && box.x + box.size <= owner.x + 1 && box.y + box.size <= owner.y + 1);
    const target = targetAt({first, last, total}, camera, {x: box.x + box.size / 2, y: box.y + box.size / 2});
    assert.equal(target.minute.number, index + 1);
  }
  assert.equal(layout.columns, 60);
  assert.equal(layout.rows, 24);
  assert.equal(rangeLabel({first, last, total}, day.start, "units"), "3 из 90 дн.");
});

test("adjacent days have selectable minutes and zoom keeps the cursor fixed", () => {
  const first = parseDate("2026-12-21"), total = 6;
  const range = {first, total, last: first + total - 1};
  const camera = new Camera();
  camera.columns = 3;
  camera.rows = 2;
  camera.resize(1220, 900);
  camera.focus({x: 1.5, y: 1.1}, 360, false);

  for (const index of [1, 4, 5]) {
    const owner = dayBox(index, camera.columns);
    const layout = minuteLayout(dayPeriod(first + index));
    const square = minuteBox(owner, layout, 1439);
    const target = targetAt(range, camera, {x: square.x + square.size / 2, y: square.y + square.size / 2});
    assert.equal(target.day.number, first + index);
    assert.equal(target.minute.number, 1440);
  }

  const anchor = {x: 850, y: 450};
  const world = camera.point(anchor.x, anchor.y);
  camera.zoom(anchor.x, anchor.y, 100_000);
  camera.advance(true);
  assert.equal(camera.scale, camera.maximum);
  assert.ok(camera.scale > camera.dayScale);
  const fixed = camera.point(anchor.x, anchor.y);
  assert.ok(Math.abs(world.x - fixed.x) < 1e-10 && Math.abs(world.y - fixed.y) < 1e-10);
});

test("the last second and last millisecond are reachable through the nested grid", () => {
  const first = parseDate("2026-12-21");
  const range = {first, total: 1};
  const camera = new Camera();
  camera.resize(1220, 900);
  const day = dayPeriod(first);
  const minute = minutePeriod(day, 0);
  const box = minuteBox(dayBox(0, 1), minuteLayout(day), 0);
  const secondLayout = subLayout(minute, 0);
  assert.equal(secondLayout.count, 60);
  const second = {
    x: box.x + (secondLayout.x + secondLayout.size * 9) * box.size,
    y: box.y + (secondLayout.y + secondLayout.size * 5) * box.size,
    size: secondLayout.size * box.size
  };
  camera.focus({x: box.x + box.size / 2, y: box.y + box.size / 2}, camera.dayScale / box.size, false);
  const target = targetAt(range, camera, {x: second.x + second.size / 2, y: second.y + second.size / 2});
  assert.equal(target.depth, 2);
  assert.equal(target.period.number, 60);
  assert.equal(target.period.end, minute.end);

  const millis = subLayout(target.period, 1);
  assert.equal(millis.count, 1000);
  camera.focus({x: second.x + second.size / 2, y: second.y + second.size / 2}, camera.dayScale / second.size, false);
  const last = targetAt(range, camera, {
    x: second.x + (millis.x + millis.size * 39.5) * second.size,
    y: second.y + (millis.y + millis.size * 24.5) * second.size
  });
  assert.equal(last.depth, 3);
  assert.equal(last.period.number, 1000);
  assert.equal(last.period.start, minute.end - 1);
  assert.ok(camera.dayScale / last.box.size <= camera.maximum);
});
