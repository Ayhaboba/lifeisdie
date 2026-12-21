const DAY = 86_400_000;
const MINUTE = 60_000;
const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
const decimals = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const integers = new Intl.NumberFormat("ru-RU");

function midnight(y, m, d, utc) {
  const date = new Date(2000, 0, 1);
  if (utc) {
    date.setUTCFullYear(y, m, d);
    date.setUTCHours(0, 0, 0, 0);
  } else {
    date.setFullYear(y, m, d);
    date.setHours(0, 0, 0, 0);
  }
  return +date;
}

export function parseDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const number = midnight(year, month - 1, day, true) / DAY;
  const resolved = new Date(number * DAY);
  return year > 0 && resolved.getUTCFullYear() === year && resolved.getUTCMonth() === month - 1 &&
    resolved.getUTCDate() === day ? number : null;
}

function localStart(number) {
  const date = new Date(number * DAY);
  return midnight(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), false);
}

export function civilDay(time) {
  const date = new Date(time);
  return midnight(date.getFullYear(), date.getMonth(), date.getDate(), true) / DAY;
}

export function dayPeriod(number) {
  return { number, start: localStart(number), end: localStart(number + 1) };
}

export function dayLabel(number, compact = false) {
  // Format the civil date rather than normalizing missing dates across a zone change.
  const date = new Date(number * DAY + DAY / 2);
  return (compact ? shortDate : dateFormat).format(date);
}

export function timeLabel(time) {
  return new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" }).format(time);
}

export function minuteCount(period) {
  return Math.ceil((period.end - period.start) / MINUTE);
}

export function minutePeriod(day, index) {
  const start = day.start + index * MINUTE;
  return { number: index + 1, start, end: Math.min(start + MINUTE, day.end) };
}

export function elapsed(period, now) {
  return Math.max(0, Math.min(period.end - period.start, now - period.start));
}

export function progress(period, now) {
  return period.end > period.start ? elapsed(period, now) / (period.end - period.start) : Number(now >= period.end);
}

export function valueLabel(period, now, mode, minute = false) {
  if (mode === "percent") return `${decimals.format(Math.floor(progress(period, now) * 10_000) / 100)}%`;
  const step = minute ? 1000 : MINUTE;
  const count = elapsed(period, now);
  const total = period.end - period.start;
  const full = count === total ? Math.ceil(total / step) : Math.floor(count / step);
  return `${integers.format(full)} из ${integers.format(Math.ceil(total / step))} ${minute ? "с" : "мин"}`;
}

export function rangeLabel(total, now, range, mode) {
  const today = civilDay(now);
  const past = Math.max(0, Math.min(total, today - range.first));
  if (mode === "units") return `${integers.format(past)} из ${integers.format(total)} дн.`;
  const fraction = today >= range.first && today <= range.last ? progress(dayPeriod(today), now) : 0;
  return `${decimals.format(Math.floor((past + fraction) / total * 10_000) / 100)}%`;
}

export function grainLabel(period, now) {
  return `${integers.format(elapsed(period, now))} мс`;
}
