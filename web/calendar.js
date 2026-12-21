"use strict";

const Calendar = (() => {
  const scaleNames = ["Век", "Десятилетие", "Год", "Месяц", "День", "Час", "Минута", "Секунда"];
  const scaleKeys = ["century", "decade", "year", "month", "day", "hour", "minute", "second"];
  const shortDay = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short" });
  const longDay = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });
  const monthName = new Intl.DateTimeFormat("ru-RU", { month: "long" });
  const shortClock = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
  const longClock = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const pad = number => String(number).padStart(2, "0");

  function midnight(year, month = 0, day = 1) {
    const date = new Date(2000, 0, 1);
    date.setFullYear(year, month, day);
    date.setHours(0, 0, 0, 0);
    return +date;
  }

  function clockChange(left, right) {
    const priorOffset = new Date(left).getTimezoneOffset();
    while (right - left > 1) {
      const current = Math.floor((left + right) / 2);
      if (new Date(current).getTimezoneOffset() === priorOffset) left = current;
      else right = current;
    }
    return right;
  }

  function hourRemainder(date) {
    return date.getMinutes() * 60_000 + date.getSeconds() * 1000 + date.getMilliseconds();
  }

  function start(unit, time) {
    const date = new Date(time);
    const year = date.getFullYear(), month = date.getMonth(), day = date.getDate();
    switch (unit) {
      case 0: return midnight(1 + Math.floor((year - 1) / 100) * 100);
      case 1: return midnight(1 + Math.floor((year - 1) / 10) * 10);
      case 2: return midnight(year);
      case 3: return midnight(year, month);
      case 4: return midnight(year, month, day);
      case 5: {
        const nominal = time - hourRemainder(date);
        return new Date(nominal).getTimezoneOffset() === date.getTimezoneOffset()
          ? nominal : clockChange(nominal, time);
      }
      case 6: return time - date.getSeconds() * 1000 - date.getMilliseconds();
      case 7: return time - date.getMilliseconds();
    }
  }

  function end(unit, left) {
    const date = new Date(left);
    const year = date.getFullYear(), month = date.getMonth(), day = date.getDate();
    switch (unit) {
      case 0: return midnight(year + 100);
      case 1: return midnight(year + 10);
      case 2: return midnight(year + 1);
      case 3: return midnight(year, month + 1);
      case 4: return midnight(year, month, day + 1);
      case 5: {
        const nominal = left + 3_600_000 - hourRemainder(date);
        return new Date(nominal - 1).getTimezoneOffset() === date.getTimezoneOffset()
          ? nominal : clockChange(left, nominal - 1);
      }
      case 6: return left + 60_000;
      case 7: return left + 1000;
    }
  }

  function title(unit, left, right, compact = false) {
    const date = new Date(left);
    switch (unit) {
      case 0:
      case 1: return `${date.getFullYear()}–${new Date(right - 1).getFullYear()}`;
      case 2: return String(date.getFullYear());
      case 3: {
        const month = monthName.format(date);
        return month[0].toUpperCase() + month.slice(1);
      }
      case 4: return compact ? shortDay.format(date).replace(/\.$/, "") : longDay.format(date);
      case 5: return shortClock.format(date);
      case 6: return compact ? pad(date.getMinutes()) : shortClock.format(date);
      case 7: return compact ? pad(date.getSeconds()) : longClock.format(date);
    }
  }

  function span(unit, left, right) {
    const label = title(unit, left, right);
    const compact = title(unit, left, right, true);
    return { unit, left, right, label, compact };
  }

  function next(parent) {
    const unit = parent.unit + 1;
    if (unit === scaleKeys.length) return [];
    const items = [];
    let left = parent.left;
    while (left < parent.right) {
      const right = Math.min(parent.right, end(unit, start(unit, left)));
      items.push(span(unit, left, right));
      left = right;
    }
    return items;
  }

  function century(time) {
    const left = start(0, time);
    return span(0, left, end(0, left));
  }

  return { scaleNames, scaleKeys, next, century };
})();

if (typeof module !== "undefined") module.exports = Calendar;
