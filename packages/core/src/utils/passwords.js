import { argon2id } from '@noble/hashes/argon2.js'
import { randomBytes } from '@noble/hashes/utils.js'
import bcrypt from 'bcryptjs'

/**
 * Password hashing for staff and portal logins: argon2id at OWASP's settings
 * (19 MiB memory, 2 passes, 1 lane), stored in the standard PHC string format.
 * A bcrypt hash from before argon2id still verifies; `needsRehash` says when to
 * replace one at the next sign-in. Pure JS (@noble/hashes, bcryptjs), so it runs
 * unmodified in Node and React Native, like the rest of core.
 */

export const ARGON2 = { m: 19 * 1024, t: 2, p: 1, dkLen: 32, saltLen: 16 }

const PREFIX = `$argon2id$v=19$m=${ARGON2.m},t=${ARGON2.t},p=${ARGON2.p}$`
const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/
const BCRYPT = /^\$2[aby]\$\d\d\$/

/** Unpadded standard base64, as the PHC format writes it. */
function b64 (bytes) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/=+$/, '')
}

function unb64 (text) {
  const s = atob(text)
  const out = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i)
  return out
}

/** Compare two byte arrays in time that does not depend on where they differ. */
function sameBytes (a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/**
 * Hash a password with argon2id.
 * @param {string} password
 * @returns {string} PHC string, `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`
 */
export function hashPassword (password) {
  const salt = randomBytes(ARGON2.saltLen)
  const hash = argon2id(password, salt, { m: ARGON2.m, t: ARGON2.t, p: ARGON2.p, dkLen: ARGON2.dkLen })
  return `${PREFIX}${b64(salt)}$${b64(hash)}`
}

/**
 * Check a password against a stored argon2id or bcrypt hash. An empty, unknown
 * or broken hash is a plain false, never an exception.
 * @param {string} password
 * @param {string} stored
 * @returns {boolean}
 */
export function verifyPassword (password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string' || !stored) return false
  if (BCRYPT.test(stored)) return bcrypt.compareSync(password, stored)
  const parts = PHC.exec(stored)
  if (!parts) return false
  const [, m, t, p, salt, expected] = parts
  try {
    const want = unb64(expected)
    const got = argon2id(password, unb64(salt), { m: Number(m), t: Number(t), p: Number(p), dkLen: want.length })
    return sameBytes(got, want)
  } catch {
    return false
  }
}

/**
 * Whether a stored hash should be replaced at the next sign-in: anything that
 * is not argon2id at the current settings.
 * @param {string} stored
 * @returns {boolean}
 */
export function needsRehash (stored) {
  return typeof stored !== 'string' || !stored.startsWith(PREFIX)
}
