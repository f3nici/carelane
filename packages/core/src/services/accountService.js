import { hashPassword, verifyPassword } from '../utils/passwords.js'
import { ApiError } from '../errors.js'

/**
 * Account credential management (password changes). Kept in the service layer
 * so routes never deal with hashing directly. Passwords are argon2id-hashed
 * (utils/passwords.js, a bcrypt hash from before still verifies) — they are
 * never reversibly encrypted. It is pure JS, so this runs on both hosts.
 * @param {import('./index.js').CoreContext} ctx
 */
export function createAccountService (ctx) {
  const { sqlite } = ctx
  const now = () => new Date(ctx.now()).toISOString()

  /** Fetch a user row by id or throw 404. */
  function getUser (userId) {
    const user = sqlite.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    if (!user) throw new ApiError(404, 'NOT_FOUND', 'User not found')
    return user
  }

  /**
   * Change a user's password after verifying their current one. Rejects a no-op
   * (new === current) so the change is meaningful.
   * @param {number} userId
   * @param {string} currentPassword
   * @param {string} newPassword
   */
  function changePassword (userId, currentPassword, newPassword) {
    const user = getUser(userId)
    if (!verifyPassword(currentPassword, user.password_hash)) {
      throw new ApiError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect')
    }
    if (verifyPassword(newPassword, user.password_hash)) {
      throw new ApiError(400, 'PASSWORD_UNCHANGED', 'New password must be different from the current one')
    }
    sqlite.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(hashPassword(newPassword), now(), userId)
  }

  /**
   * Destroy all persisted sessions belonging to a user except the one to keep.
   * Used after a password change so other (possibly attacker) sessions are
   * revoked. Operates directly on the better-sqlite3-session-store `sessions`
   * table; `userId` is stored inside the JSON `sess` blob.
   * @param {number} userId
   * @param {string} [keepSid] session id to preserve (the current request's)
   * @returns {number} number of sessions removed
   */
  function destroyOtherSessions (userId, keepSid = '') {
    const res = sqlite.prepare(
      "DELETE FROM sessions WHERE json_extract(sess, '$.userId') = ? AND sid != ?"
    ).run(userId, keepSid)
    return res.changes
  }

  /**
   * Force-set a user's password by username (offline CLI recovery only — there is
   * no current-password check). Returns the affected user id.
   * @param {string} username
   * @param {string} newPassword
   * @returns {number} user id
   */
  function setPasswordByUsername (username, newPassword) {
    const user = sqlite.prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE ORDER BY (username = ?) DESC, id LIMIT 1').get(username, username)
    if (!user) throw new ApiError(404, 'NOT_FOUND', `No user named "${username}"`)
    sqlite.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(hashPassword(newPassword), now(), user.id)
    return user.id
  }

  return { changePassword, destroyOtherSessions, setPasswordByUsername }
}
