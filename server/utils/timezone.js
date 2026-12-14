// Wall-clock helpers for the operator timezone (the `google_calendar_timezone`
// setting, shared by the calendar mirror, ntfy and the roster clock). Built on
// Intl so they follow DST without a timezone library.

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
 * Wall-clock parts ({year,month,day,hour,minute}) of an instant in a timezone.
 * @param {Date} date
 * @param {string} timeZone
 * @returns {Record<string,string>}
 */
export function localParts (date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).formatToParts(date)
  const o = {}
  for (const p of parts) o[p.type] = p.value
  return o
}

/**
 * Local calendar date (YYYY-MM-DD) of an instant in a timezone.
 * @param {Date} date
 * @param {string} timeZone
 * @returns {string}
 */
export function localDate (date, timeZone) {
  const o = localParts(date, timeZone)
  return `${o.year}-${o.month}-${o.day}`
}

/**
 * Local wall-clock time (HH:MM) of an instant in a timezone.
 * @param {Date} date
 * @param {string} timeZone
 * @returns {string}
 */
export function localTime (date, timeZone) {
  const o = localParts(date, timeZone)
  // hour12:false can render midnight as '24' on some platforms — normalise.
  const hh = o.hour === '24' ? '00' : o.hour
  return `${hh}:${o.minute}`
}

/**
 * Minutes a timezone is ahead of UTC at a given instant (handles DST).
 * @param {Date} date
 * @param {string} timeZone
 * @returns {number}
 */
export function tzOffsetMinutes (date, timeZone) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(date).find(p => p.type === 'timeZoneName')?.value || 'GMT+0'
  const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(name)
  if (!m) return 0
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0))
}

/**
 * UTC instant (ms) for a wall-clock date+time in a timezone.
 * @param {string} dateStr YYYY-MM-DD
 * @param {string} timeStr HH:MM
 * @param {string} timeZone
 * @returns {number} epoch ms, or NaN for an unparseable date/time
 */
export function zonedToUtcMs (dateStr, timeStr, timeZone) {
  const guess = Date.parse(`${dateStr}T${timeStr}:00Z`)
  if (Number.isNaN(guess)) return NaN
  return guess - tzOffsetMinutes(new Date(guess), timeZone) * 60000
}

/**
 * Calendar date a timed shift ends on. A shift whose end time is not after its
 * start time runs overnight (matching the note duration rule, which adds 24h
 * when end <= start), so it ends on the following day — otherwise a calendar
 * event would end before it starts.
 * @param {string} dateStr YYYY-MM-DD the shift starts on
 * @param {string} startTime HH:MM
 * @param {string} endTime HH:MM
 * @returns {string} YYYY-MM-DD
 */
export function shiftEndDate (dateStr, startTime, endTime) {
  if (!startTime || !endTime || endTime > startTime) return dateStr
  const next = new Date(`${dateStr}T00:00:00Z`)
  next.setUTCDate(next.getUTCDate() + 1)
  return next.toISOString().slice(0, 10)
}
