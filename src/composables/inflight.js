// Writes in flight. A second identical write (a double click, a key held on
// Enter) joins the first instead of saving twice, and the page is told while
// any write is running so it can show that and hold the submit buttons.

const pending = new Map()
const listeners = new Set()
let running = 0

function notify () {
  for (const fn of listeners) fn(running > 0)
}

function stableBody (body) {
  try { return JSON.stringify(body ?? null) } catch { return String(Math.random()) }
}

/**
 * Count a write as running until it settles.
 * @template T
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export function trackWrite (run) {
  running++
  notify()
  let p
  try { p = Promise.resolve(run()) } catch (err) { p = Promise.reject(err) }
  return p.finally(() => { running--; notify() })
}

/**
 * Run a write, or join the identical one already running.
 * @template T
 * @param {string} method
 * @param {string} url
 * @param {*} body
 * @param {() => Promise<T>} run
 * @returns {Promise<T>}
 */
export function shareWrite (method, url, body, run) {
  const key = `${method} ${url} ${stableBody(body)}`
  if (pending.has(key)) return pending.get(key)
  const p = trackWrite(run).finally(() => pending.delete(key))
  pending.set(key, p)
  return p
}

/**
 * Listen for the busy state (true while any write runs).
 * @param {(busy:boolean) => void} fn
 * @returns {() => void} unsubscribe
 */
export function onWritesChange (fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** True while any write runs. */
export function writesRunning () {
  return running > 0
}

/**
 * A fresh key for the `Idempotency-Key` header, so a retried save (a dropped
 * connection, the offline queue) is stored once.
 * @returns {string}
 */
export function newIdempotencyKey () {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}
