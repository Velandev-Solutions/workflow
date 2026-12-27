/**
 * Timezone-safe calendar date helpers using "YYYY-MM-DD" keys.
 * Keeping daily scheduling on date strings avoids UTC midnight off-by-one bugs.
 */

const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_TZ = 'Asia/Kolkata';

export function isValidDateKey(value: string): boolean {
  if (!DATE_KEY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function todayInTz(tz: string = DEFAULT_TZ): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function toUtcDate(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatUtcDate(dt: Date): string {
  return dt.toISOString().slice(0, 10);
}

export function addDays(dateKey: string, days: number): string {
  const dt = toUtcDate(dateKey);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatUtcDate(dt);
}

export function dayOfWeekUtc(dateKey: string): number {
  return toUtcDate(dateKey).getUTCDay(); // 0=Sun..6=Sat
}

export function nextWorkDay(dateKey: string): string {
  let next = addDays(dateKey, 1);
  while (dayOfWeekUtc(next) === 0 || dayOfWeekUtc(next) === 6) {
    next = addDays(next, 1);
  }
  return next;
}

export function listDates(fromKey: string, toKey: string, maxDays = 31): string[] {
  if (!isValidDateKey(fromKey) || !isValidDateKey(toKey) || fromKey > toKey) return [];
  const out: string[] = [];
  let cur = fromKey;
  while (cur <= toKey && out.length < maxDays) {
    out.push(cur);
    cur = addDays(cur, 1);
  }
  return out;
}

const WEEKDAY_CODES = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const;

export function matchesRecurrence(recurrence: string, dateKey: string): boolean {
  const norm = recurrence.trim().toLowerCase();
  const dow = dayOfWeekUtc(dateKey);
  if (norm === 'daily') return true;
  if (norm === 'weekdays') return dow >= 1 && dow <= 5;
  if (norm.startsWith('weekly:')) {
    const days = norm
      .slice('weekly:'.length)
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    return days.includes(WEEKDAY_CODES[dow]);
  }
  return false;
}
