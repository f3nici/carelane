import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import bcrypt from 'bcryptjs'
import { freshDb } from './helpers/db.js'

// The sign-in's second step (Fenici standard, section 4): a password that is
// right asks for the authenticator code, a wrong code is refused in plain
// words, and a recovery code works as typed, dashes and all.
let app, codes, secret, totp

beforeAll(async () => {
  const { sqlite } = await freshDb()
  const { createApp } = await import('../server/app.js')
  app = createApp()
  const twoFactor = await import('../server/services/twoFactorService.js')
  totp = await import('../server/services/totpService.js')
  const id = sqlite.prepare("INSERT INTO users (username, password_hash, role, active) VALUES ('coder', ?, 'admin', 1)")
    .run(bcrypt.hashSync('a-long-password', 4)).lastInsertRowid
  ;({ secret } = twoFactor.beginSetup(id))
  ;({ recovery_codes: codes } = twoFactor.confirmSetup(id, totp.generateToken(secret)))
})

const signIn = body => request(app).post('/api/v1/auth/login').send({ username: 'coder', password: 'a-long-password', ...body })

describe('sign-in with an authenticator app', () => {
  it('asks for the code once the password is right, without a session', async () => {
    const res = await signIn({})
    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ totp_required: true })
  })

  it('refuses a wrong code in plain words', async () => {
    const res = await signIn({ token: '000000' })
    expect(res.status).toBe(401)
    expect(res.body.error.code).toBe('INVALID_2FA')
    expect(res.body.error.message).toBe('That code is wrong or has expired')
  })

  it('signs in with a recovery code typed with its dashes', async () => {
    expect(codes[0]).toMatch(/-/)
    const res = await signIn({ token: codes[0] })
    expect(res.status).toBe(200)
    expect(res.body.data.username).toBe('coder')
    expect(res.body.data.theme).toBe('auto')
  })
})
