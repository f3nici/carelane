// Calendar-day helpers in the app's time zone. Shift dates, due dates and
// "today" are local calendar days, so they come from the configured zone,
// never from UTC or the server's own clock by accident (STANDARDS.md 10).

export const DEFAULT_TIME_ZONE = 'Australia/Perth'

/**
 * True when `timeZone` is an IANA zone this runtime understands.
 * @param {string} timeZone
 * @returns {boolean}
 */
export function isValidTimeZone (timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(0)
    return true
  } catch { return false }
}

/**
 * Local calendar date (YYYY-MM-DD) of an instant in a time zone.
 * @param {number|Date} instant epoch ms or Date
 * @param {string} timeZone
 * @returns {string}
 */
export function localDateIn (instant, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(instant))
  const o = {}
  for (const p of parts) o[p.type] = p.value
  return `${o.year}-${o.month}-${o.day}`
}

/**
 * Add whole days to a YYYY-MM-DD date (calendar arithmetic, no time zone).
 * @param {string} date YYYY-MM-DD
 * @param {number} days
 * @returns {string} YYYY-MM-DD
 */
export function addDaysToDate (date, days) {
  const d = new Date(`${date}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}
