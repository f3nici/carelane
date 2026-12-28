import { describe, it, expect } from 'vitest'
import { friendlyIssue, validate } from '../server/middleware/validate.js'
import {
  clientSchema, shiftSchema, changePasswordSchema, userCreateSchema, loginSchema
} from '../server/utils/validators.js'

/** Run a schema through the middleware; returns the error or the parsed body. */
function run (schema, body) {
  const req = { body }
  let error = null
  validate(schema)(req, {}, err => { error = err || null })
  return error || req.body
}

describe('validation messages are plain words (STANDARDS.md 9)', () => {
  it('names the field and never shows the library wording', () => {
    const err = run(clientSchema, { first_name: '   ', last_name: 'Lee' })
    expect(err.status).toBe(400)
    expect(err.message).toBe("First name can't be empty")
    expect(err.message).not.toMatch(/Too small|expected/)
  })

  it('says a required field is missing', () => {
    const err = run(loginSchema, {})
    expect(err.message).toBe('Username is required')
  })

  it('keeps a message written in the schema', () => {
    expect(friendlyIssue({ code: 'custom', path: ['new_password'], message: 'must be at least 10 characters' }))
      .toBe('New password must be at least 10 characters')
    expect(friendlyIssue({ code: 'custom', path: ['ndis_number'], message: 'NDIS number must be 9 digits' }))
      .toBe('NDIS number must be 9 digits')
  })
})

describe('text input edge cases (STANDARDS.md 10)', () => {
  it('trims text and turns whitespace-only optional text into nothing', () => {
    const body = run(shiftSchema, { client_id: 1, shift_date: '2026-12-28', body: '  Went to the park.  ', support_provided: '   ' })
    expect(body.body).toBe('Went to the park.')
    expect(body.support_provided).toBeNull()
  })

  it('accepts emoji and non-Latin names', () => {
    const body = run(clientSchema, { first_name: '🦘 Kai', last_name: 'محمد', preferred_name: '李' })
    expect(body.first_name).toBe('🦘 Kai')
    expect(body.last_name).toBe('محمد')
  })

  it('caps names with a clear message', () => {
    const err = run(clientSchema, { first_name: 'A', last_name: 'x'.repeat(121) })
    expect(err.message).toBe('Last name is too long. Keep it to 120 characters or fewer')
  })

  it('takes a 5,000 word note but refuses one past the cap', () => {
    const words = Array.from({ length: 5000 }, (_, i) => `word${i}`).join(' ')
    expect(run(shiftSchema, { client_id: 1, shift_date: '2026-12-28', body: words }).body).toBe(words)
    const err = run(shiftSchema, { client_id: 1, shift_date: '2026-12-28', body: 'x'.repeat(100001) })
    expect(err.message).toMatch(/^Body is too long/)
  })

  it('accepts plus and private relay email addresses', () => {
    for (const email of ['sam+ndis@example.com', 'abc123@privaterelay.appleid.com']) {
      expect(run(clientSchema, { first_name: 'A', last_name: 'B', email }).email).toBe(email)
    }
  })
})

describe('password edge cases (STANDARDS.md 10)', () => {
  it('refuses a new password of only spaces', () => {
    const err = run(changePasswordSchema, { current_password: 'old-password', new_password: ' '.repeat(12) })
    expect(err.message).toBe("New password can't be only spaces")
    const err2 = run(userCreateSchema, { username: 'sam', display_name: 'Sam', password: ' '.repeat(12) })
    expect(err2.message).toBe("Password can't be only spaces")
  })

  it('keeps spaces in a password exactly as typed', () => {
    const body = run(changePasswordSchema, { current_password: ' old pass ', new_password: '  new pass phrase  ' })
    expect(body.current_password).toBe(' old pass ')
    expect(body.new_password).toBe('  new pass phrase  ')
    expect(run(loginSchema, { username: ' admin ', password: ' p w ' }).password).toBe(' p w ')
  })

  it('caps a password so a huge one never reaches the hasher', () => {
    expect(run(loginSchema, { username: 'admin', password: 'x'.repeat(1001) }).status).toBe(400)
  })
})
