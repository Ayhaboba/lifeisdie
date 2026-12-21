"use strict";

const Time = (() => {
  const count = new Intl.NumberFormat("ru-RU");
  const month = new Intl.DateTimeFormat("ru-RU", { month: "long" });
  const calendarDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric" });
  const numericDate = new Intl.DateTimeFormat("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
  const clock = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const pad = (n, width = 2) => String(n).padStart(width, "0");
  const fixed = { hour: 3_600_000, minute: 60_000, second: 1000, millisecond: 1 };
  const labels = {
    infinity: "Бесконечность", millennium: "Тысячелетие", century: "Век", year: "Год",
    month: "Месяц", week: "Неделя", day: "День", hour: "Час", minute: "Минута",
    second: "Секунда", millisecond: "Миллисекунда"
  };
  const plurals = {
    millennium: "Тысячелетия", century: "Века", year: "Годы", month: "Месяцы",
    day: "Дни", hour: "Часы", minute: "Минуты", second: "Секунды", millisecond: "Миллисекунды"
  };
  const scales = Object.keys(labels);
  // ISO weeks overlap months, so they are a separate route to calendar days.
  const childOf = {
    infinity: "millennium", millennium: "century", century: "year", year: "month",
    month: "day", week: "day", day: "hour", hour: "minute", minute: "second", second: "millisecond"
  };
  const mainPath = scales.filter(key => key !== "week");

  function dateAt(year, month = 0, day = 1) {
    const date = new Date(2000, 0, 1);
    date.setFullYear(year, month, day);
    date.setHours(0, 0, 0, 0);
    return +date;
  }

  const min = dateAt(1);
  const max = dateAt(9001);
  const clamp = value => Math.max(min, Math.min(max - 1, value));

  function offsetChange(left, right) {
    const offset = new Date(left).getTimezoneOffset();
    while (right - left > 1) {
      const midpoint = Math.floor((left + right) / 2);
      if (new Date(midpoint).getTimezoneOffset() === offset) left = midpoint;
      else right = midpoint;
    }
    return right;
  }

  function hourRemainder(date) {
    return date.getMinutes() * 60_000 + date.getSeconds() * 1000 + date.getMilliseconds();
  }

  function start(unit, time) {
    const d = new Date(time);
    const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    switch (unit) {
      case "infinity": return min;
      case "millennium": return dateAt(Math.floor((y - 1) / 1000) * 1000 + 1);
      case "century": return dateAt(Math.floor((y - 1) / 100) * 100 + 1);
      case "year": return dateAt(y);
      case "month": return dateAt(y, m);
      case "week": return dateAt(y, m, day - (d.getDay() + 6) % 7);
      case "day": return dateAt(y, m, day);
      // Subtraction from the original instant preserves the offset during repeated hours.
      case "hour": {
        const nominal = time - hourRemainder(d);
        return new Date(nominal).getTimezoneOffset() === d.getTimezoneOffset()
          ? nominal : offsetChange(nominal, time);
      }
      case "minute": return time - d.getSeconds() * 1000 - d.getMilliseconds();
      case "second": return time - d.getMilliseconds();
      case "millisecond": return time;
    }
  }

  function step(unit, time, direction = 1) {
    if (unit === "hour") {
      if (direction < 0) return start("hour", time - 1);
      const date = new Date(time);
      const nominal = time + fixed.hour - hourRemainder(date);
      return new Date(nominal - 1).getTimezoneOffset() === date.getTimezoneOffset()
        ? nominal : offsetChange(time, nominal - 1);
    }
    if (fixed[unit]) return time + direction * fixed[unit];
    if (unit === "infinity") return direction > 0 ? max : min;
    const d = new Date(time);
    const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    switch (unit) {
      case "millennium": return dateAt(y + direction * 1000);
      case "century": return dateAt(y + direction * 100);
      case "year": return dateAt(y + direction);
      case "month": return dateAt(y, m + direction);
      case "week": return dateAt(y, m, day + direction * 7);
      case "day": return dateAt(y, m, day + direction);
    }
  }

  function bounds(unit, time) {
    const left = start(unit, clamp(time));
    return [Math.max(min, left), Math.min(max, step(unit, left))];
  }

  function split(unit, left, right) {
    const child = childOf[unit];
    if (!child) return [];
    const items = [];
    let cursor = left;
    while (cursor < right) {
      const stop = Math.min(right, step(child, start(child, cursor)));
      items.push({ start: cursor, end: stop });
      cursor = stop;
    }
    return items;
  }

  function fraction(now, left, right) {
    return Math.max(0, Math.min(1, (now - left) / (right - left)));
  }

  function isoWeek(time) {
    const local = new Date(time);
    const day = new Date(0);
    day.setUTCFullYear(local.getFullYear(), local.getMonth(), local.getDate());
    day.setUTCDate(day.getUTCDate() + 3 - (day.getUTCDay() + 6) % 7);
    const jan = new Date(0);
    jan.setUTCFullYear(day.getUTCFullYear(), 0, 1);
    return [day.getUTCFullYear(), 1 + Math.floor((day - jan) / 604_800_000)];
  }

  function title(unit, time) {
    const d = new Date(time);
    const y = d.getFullYear();
    switch (unit) {
      case "infinity": return "Горизонт в 9 000 лет";
      case "millennium": return `${y}–${y + 999}`;
      case "century": return `${y}–${y + 99}`;
      case "year": return String(y);
      case "month": {
        const name = month.format(d);
        return `${name[0].toUpperCase()}${name.slice(1)} ${y}`;
      }
      case "week": {
        const [year, week] = isoWeek(time);
        return `Неделя ${week} · ${year}`;
      }
      case "day": return calendarDate.format(d);
      case "hour": return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      case "minute": return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
      case "second": return clock.format(d);
      case "millisecond": return `${clock.format(d)}.${pad(d.getMilliseconds(), 3)}`;
    }
  }

  function short(unit, time) {
    const d = new Date(time);
    switch (unit) {
      case "millennium":
      case "century":
      case "year": return String(d.getFullYear());
      case "month": return month.format(d).slice(0, 3);
      case "day": return pad(d.getDate());
      case "hour": return pad(d.getHours());
      case "minute": return pad(d.getMinutes());
      case "second": return pad(d.getSeconds());
      case "millisecond": return pad(d.getMilliseconds(), 3);
    }
  }

  function chooseWord(n, words) {
    if (n % 100 >= 11 && n % 100 <= 14) return words[2];
    return n % 10 === 1 ? words[0] : n % 10 >= 2 && n % 10 <= 4 ? words[1] : words[2];
  }

  function addCalendarYears(time, years) {
    const date = new Date(time);
    const year = date.getFullYear() + years;
    const month = date.getMonth();
    const lastDay = new Date(dateAt(year, month + 1) - 1).getDate();
    return dateAt(year, month, Math.min(date.getDate(), lastDay));
  }

  function age(birth, now) {
    const born = new Date(birth), today = new Date(now);
    let months = (today.getFullYear() - born.getFullYear()) * 12 + today.getMonth() - born.getMonth();

    function anniversary(inMonths) {
      const d = new Date(born);
      d.setDate(1);
      d.setMonth(d.getMonth() + inMonths);
      const daysInMonth = new Date(step("month", start("month", +d)) - 1).getDate();
      d.setDate(Math.min(born.getDate(), daysInMonth));
      return d;
    }

    if (anniversary(months) > today) months--;
    const last = anniversary(months);
    const days = Math.max(0, Math.round((dateAt(today.getFullYear(), today.getMonth(), today.getDate()) -
      dateAt(last.getFullYear(), last.getMonth(), last.getDate())) / 86_400_000));
    const years = Math.floor(months / 12);
    const rest = months % 12;
    return [
      `${years} ${chooseWord(years, ["год", "года", "лет"])}`,
      `${rest} ${chooseWord(rest, ["месяц", "месяца", "месяцев"])}`,
      `${days} ${chooseWord(days, ["день", "дня", "дней"])}`
    ].join(" · ");
  }

  return { count, pad, min, max, clamp, start, step, bounds, split, fraction, labels, plurals,
    scales, childOf, mainPath, title, short, age, addCalendarYears, chooseWord, clock, calendarDate, numericDate };
})();

if (typeof module !== "undefined") module.exports = Time;
