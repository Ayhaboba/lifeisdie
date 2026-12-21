const DAY = 86_400_000;
const MINUTE = 60_000;
const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const shortDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const localTime = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });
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
  return localTime.format(time);
}

export function dayTitle(number) {
  return longDate.format(number * DAY);
}

export function remainingLabel(period, now) {
  const minutes = Math.ceil(Math.max(0, period.end - now) / MINUTE);
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `Осталось ${hours} ч ${rest} мин` : `Осталось ${rest} мин`;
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

export function percentageStep(period, now) {
  const duration = period.end - period.start;
  if (duration <= 0) return now >= period.end ? 10_000 : 0;
  return Number(BigInt(Math.floor(elapsed(period, now))) * 10_000n / BigInt(duration));
}

export function valueLabel(period, now, mode, minute = false) {
  if (mode === "percent") return `${decimals.format(percentageStep(period, now) / 100)}%`;
  const step = minute ? 1000 : MINUTE;
  const count = elapsed(period, now);
  const total = period.end - period.start;
  const full = count === total ? Math.ceil(total / step) : Math.floor(count / step);
  return `${integers.format(full)} из ${integers.format(Math.ceil(total / step))} ${minute ? "с" : "мин"}`;
}

export function rangeLabel(range, now, mode) {
  const {total} = range;
  const today = civilDay(now);
  const past = Math.max(0, Math.min(total, today - range.first));
  if (mode === "units") return `${integers.format(past)} из ${integers.format(total)} дн.`;
  return valueLabel(range.period ?? {start: localStart(range.first), end: localStart(range.last + 1)}, now, "percent");
}

export function grainLabel(period, now) {
  return `${integers.format(elapsed(period, now))} мс`;
}
