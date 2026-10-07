/**
 * Formats a Date into an 8-digit integer dateKey (YYYYMMDD) in UTC.
 */
export function formatDateKey(date: Date = new Date()): number {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  return parseInt(`${y}${m}${d}`, 10);
}

/**
 * Calculates dateKey in UTC with quiet window cutoff.
 * If current time is cutoffHour:cutoffMinute or later, rolls over to tomorrow's dateKey
 * to allow cross-node sync and anchor preparation.
 * Defaults to 23:55 UTC cutoff.
 */
export function getDateKeyWithCutoff(
  date: Date = new Date(),
  cutoffHour = 23,
  cutoffMinute = 55,
): number {
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();

  const targetDate = new Date(date);
  if (hours === cutoffHour && minutes >= cutoffMinute) {
    targetDate.setUTCDate(targetDate.getUTCDate() + 1);
  }

  return formatDateKey(targetDate);
}

/**
 * Convenience alias for backward compatibility.
 */
export const calculateDateKeyWithCutoff = getDateKeyWithCutoff;

/**
 * Returns yesterday's dateKey in UTC.
 */
export function getYesterdayDateKey(date: Date = new Date()): number {
  const yesterday = new Date(date.getTime() - 24 * 3600 * 1000);
  return formatDateKey(yesterday);
}
