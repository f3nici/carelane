import { sqlite } from '../db/connection.js'
import { encrypt, decrypt } from '../services/cryptoService.js'
import { ApiError } from './errorHandler.js'

// How long a key is remembered. The offline queue retries well within this.
const KEEP_MS = 24 * 60 * 60 * 1000
const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,100}$/

let lastPurge = 0

/** Drop remembered keys older than KEEP_MS (at most once a minute). */
function purge (nowMs) {
  if (nowMs - lastPurge < 60 * 1000) return
  lastPurge = nowMs
  sqlite.prepare('DELETE FROM idempotency_keys WHERE created_at < ?').run(nowMs - KEEP_MS)
}

/**
 * Save-once for POSTs that carry an `Idempotency-Key` header (STANDARDS.md 10,
 * connection). The first request runs and its successful reply is kept
 * (encrypted, as it can hold participant data) for a day; a repeat with the
 * same key from the same login gets that reply back instead of saving again.
 * A repeat while the first is still running gets a 409. A failed request
 * forgets the key so a retry runs normally. Requests without the header are
 * untouched.
 */
export function idempotency (req, res, next) {
  if (req.method !== 'POST') return next()
  const key = req.get('idempotency-key')
  const userId = req.session?.userId
  if (!key || !userId) return next()
  if (!KEY_PATTERN.test(key)) return next(new ApiError(400, 'BAD_IDEMPOTENCY_KEY', 'The save key is not valid. Reload and try again.'))

  const nowMs = Date.now()
  purge(nowMs)
  const path = req.originalUrl.split('?')[0]
  const row = sqlite.prepare('SELECT path, status, body FROM idempotency_keys WHERE user_id = ? AND key = ?').get(userId, key)
  if (row) {
    if (row.path !== path) return next(new ApiError(409, 'IDEMPOTENCY_KEY_REUSED', 'This save key was already used for something else. Reload and try again.'))
    if (row.status == null) return next(new ApiError(409, 'IN_PROGRESS', 'This is still being saved. Wait a moment, then reload.'))
    res.set('Idempotent-Replay', 'true')
    return res.status(row.status).json(JSON.parse(decrypt(row.body)))
  }
  const claimed = sqlite.prepare('INSERT OR IGNORE INTO idempotency_keys (user_id, key, path, created_at) VALUES (?, ?, ?, ?)')
    .run(userId, key, path, nowMs).changes
  if (!claimed) return next(new ApiError(409, 'IN_PROGRESS', 'This is still being saved. Wait a moment, then reload.'))

  let settled = false
  const forget = () => sqlite.prepare('DELETE FROM idempotency_keys WHERE user_id = ? AND key = ? AND status IS NULL').run(userId, key)
  const json = res.json.bind(res)
  res.json = body => {
    if (!settled) {
      settled = true
      if (res.statusCode >= 200 && res.statusCode < 300) {
        sqlite.prepare('UPDATE idempotency_keys SET status = ?, body = ? WHERE user_id = ? AND key = ?')
          .run(res.statusCode, encrypt(JSON.stringify(body)), userId, key)
      } else {
        forget()
      }
    }
    return json(body)
  }
  // A reply that was not JSON leaves nothing to replay: free the key.
  res.on('finish', () => { if (!settled) { settled = true; forget() } })
  next()
}
