import { ApiError } from './errorHandler.js'

export const STALE_MESSAGE = 'This changed on another device, reload to see it'

/**
 * Refuse an edit made on a stale page (STANDARDS.md 10, two devices). The
 * browser sends the record's `updated_at` it loaded as `If-Match`; when the
 * record has changed since, the edit would silently undo the other change, so
 * it gets a 409 instead. A request without the header (an API client, the
 * mobile app) is not checked, as before.
 * @param {import('express').Request} req
 * @param {string|null|undefined} currentUpdatedAt the record's updated_at now
 */
export function assertFresh (req, currentUpdatedAt) {
  const raw = req.get('if-match')
  if (raw == null || raw === '' || raw === '*') return
  const expected = raw.trim().replace(/^W\//, '').replace(/^"(.*)"$/, '$1')
  if (expected !== String(currentUpdatedAt ?? '')) {
    throw new ApiError(409, 'STALE_EDIT', STALE_MESSAGE)
  }
}
