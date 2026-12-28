// Dates and times in the app's time zone (the server's `TZ` or the operator's
// Settings value), not the browser's. Shift dates are calendar days, so a
// Perth morning must not read as yesterday because UTC is still behind.

const STORAGE_KEY = 'carelane:tz'
const FALLBACK = 'Australia/Perth'

let zone = readStored()

function readStored () {
  try { return (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY)) || FALLBACK } catch { return FALLBACK }
}

function valid (tz) {
  if (!tz || typeof tz !== 'string') return false
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(0)
    return true
  } catch { return false }
}

/**
 * Use this zone for every date and time shown or defaulted in the app. Kept in
 * localStorage so offline use and the next load match.
 * @param {string} tz IANA zone from the server
 */
export function setAppTimeZone (tz) {
  if (!valid(tz)) return
  zone = tz
  try { localStorage.setItem(STORAGE_KEY, tz) } catch { /* storage may be unavailable */ }
}

/** The app's current time zone. */
export function appTimeZone () {
  return zone
}

/**
 * Calendar date (YYYY-MM-DD) of an instant in a time zone.
 * @param {number|string|Date} [instant] defaults to now
 * @param {string} [tz]
 * @returns {string}
 */
export function dateInZone (instant = Date.now(), tz = zone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date(instant))
  const o = {}
  for (const p of parts) o[p.type] = p.value
  return `${o.year}-${o.month}-${o.day}`
}

/**
 * Today's date in the app's time zone, for form defaults.
 * @param {number} [nowMs]
 * @returns {string} YYYY-MM-DD
 */
export function today (nowMs = Date.now()) {
  return dateInZone(nowMs, zone)
}

/**
 * The calendar day a calendar widget's Date stands for. vue-cal builds its
 * cells at local midnight in the browser, so read the browser's own date parts;
 * `toISOString()` would shift it to the previous day east of UTC.
 * @param {Date|string|number} d
 * @returns {string} YYYY-MM-DD
 */
export function calendarDay (d) {
  const x = new Date(d)
  const pad = n => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`
}

/**
 * A stored UTC instant as a date and time in the app's zone, e.g. "28 Dec 2026, 9:05 am".
 * @param {string} iso
 * @returns {string}
 */
export function formatDateTime (iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleString('en-AU', { timeZone: zone, dateStyle: 'medium', timeStyle: 'short' })
}

/**
 * A stored UTC instant as a time of day in the app's zone, e.g. "9:05 am".
 * @param {string} iso
 * @returns {string}
 */
export function formatTime (iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleTimeString('en-AU', { timeZone: zone, hour: 'numeric', minute: '2-digit' })
}

/**
 * A stored UTC instant as a date in the app's zone, e.g. "28 Dec 2026".
 * @param {string} iso
 * @returns {string}
 */
export function formatDate (iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  return d.toLocaleDateString('en-AU', { timeZone: zone, day: 'numeric', month: 'short', year: 'numeric' })
}
