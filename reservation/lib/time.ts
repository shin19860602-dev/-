// 日本時間（Asia/Tokyo）で日時を一貫して扱うための関数。
// 日本には夏時間がないため、UTC+9時間の固定オフセットで計算する。
// DBには timestamptz（時差つき日時）で保存し、画面表示と入力はすべて日本時間に変換する。

export const JST_OFFSET_MINUTES = 9 * 60;
const JST_OFFSET_MS = JST_OFFSET_MINUTES * 60 * 1000;
const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"] as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidDateStr(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function isValidTimeStr(s: unknown): s is string {
  return typeof s === "string" && TIME_RE.test(s);
}

/** 日本時間の「日付」と「時刻」から Date を作る（例: "2026-12-01", "10:30"） */
export function jstToDate(dateStr: string, timeStr: string): Date {
  if (!isValidDateStr(dateStr) || !isValidTimeStr(timeStr)) {
    throw new Error("日付または時刻の形式が正しくありません");
  }
  return new Date(`${dateStr}T${timeStr}:00+09:00`);
}

export interface JstParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  weekday: number; // 0=日曜
  minutesOfDay: number;
}

/** Date を日本時間の日付・時刻に分解する */
export function toJstParts(d: Date): JstParts {
  const shifted = new Date(d.getTime() + JST_OFFSET_MS);
  const iso = shifted.toISOString();
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  return {
    date: iso.slice(0, 10),
    time: iso.slice(11, 16),
    weekday: shifted.getUTCDay(),
    minutesOfDay: hh * 60 + mm,
  };
}

export function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
}

export function minutesToTime(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function weekdayLabel(dateStr: string): string {
  return WEEKDAYS[new Date(`${dateStr}T00:00:00Z`).getUTCDay()];
}

export function weekdayOf(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00Z`).getUTCDay();
}

/** 今日の日付（日本時間） */
export function todayJst(now: Date = new Date()): string {
  return toJstParts(now).date;
}

export function addDays(dateStr: string, n: number): string {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** その週の月曜日 */
export function startOfWeekMonday(dateStr: string): string {
  const wd = weekdayOf(dateStr);
  return addDays(dateStr, wd === 0 ? -6 : 1 - wd);
}

/** 日本時間のその日の 0:00〜翌日 0:00 */
export function jstDayRange(dateStr: string): { start: Date; end: Date } {
  return { start: jstToDate(dateStr, "00:00"), end: jstToDate(addDays(dateStr, 1), "00:00") };
}

export function addMinutes(d: Date, minutes: number): Date {
  return new Date(d.getTime() + minutes * 60 * 1000);
}

/** 例: 12月1日(火) */
export function formatJstDate(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${m}月${d}日(${weekdayLabel(dateStr)})`;
}

/** 例: 12月1日(火) 10:30 */
export function formatJst(d: Date): string {
  const p = toJstParts(d);
  return `${formatJstDate(p.date)} ${p.time}`;
}

/** 例: 12月1日(火) 10:30〜11:00 */
export function formatJstRange(start: Date, end: Date): string {
  return `${formatJst(start)}〜${toJstParts(end).time}`;
}
