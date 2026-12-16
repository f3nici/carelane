import { describe, it, expect, beforeAll } from 'vitest'
import request from 'supertest'
import bcrypt from 'bcryptjs'
import { hashPassword, verifyPassword, needsRehash } from '@carelane/core'
import { freshDb } from './helpers/db.js'

// Passwords are argon2id at OWASP's settings. One kept from before (bcrypt)
// still signs in and is rehashed at that sign-in, so nobody resets anything.

describe('password hashing', () => {
  it('hashes with argon2id at 19 MiB, 2 passes, 1 lane', () => {
    const hash = hashPassword('a-long-password')
    expect(hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true)
    expect(verifyPassword('a-long-password', hash)).toBe(true)
    expect(verifyPassword('the-wrong-one', hash)).toBe(false)
    expect(needsRehash(hash)).toBe(false)
    expect(hashPassword('same')).not.toBe(hashPassword('same'))
  })

  it('still verifies a bcrypt hash, and asks for it to be rehashed', () => {
    const old = bcrypt.hashSync('a-long-password', 4)
    expect(verifyPassword('a-long-password', old)).toBe(true)
    expect(verifyPassword('the-wrong-one', old)).toBe(false)
    expect(needsRehash(old)).toBe(true)
  })

  it('refuses an empty, unknown or broken hash rather than throwing', () => {
    expect(verifyPassword('x', '')).toBe(false)
    expect(verifyPassword('x', 'plaintext')).toBe(false)
    expect(verifyPassword('x', '$argon2id$v=19$m=19456,t=2,p=1$broken')).toBe(false)
    expect(needsRehash('$argon2id$v=19$m=4096,t=3,p=1$c2FsdHNhbHQ$aGFzaGhhc2g')).toBe(true)
  })
})

describe('a bcrypt password at sign-in', () => {
  let app, sqlite, portal, clientId

  beforeAll(async () => {
    ;({ sqlite } = await freshDb())
    const { createApp } = await import('../server/app.js')
    app = createApp()
    portal = await import('../server/services/portalService.js')
    const clients = await import('../server/services/clientService.js')
    sqlite.prepare("INSERT INTO users (username, password_hash, role, active) VALUES ('olduser', ?, 'admin', 1)")
      .run(bcrypt.hashSync('a-long-password', 4))
    clientId = clients.createClient({ first_name: 'Portal', last_name: 'Person', ndis_number: '452000009', active: 1 }).id
    sqlite.prepare(`INSERT INTO client_portal_accounts (client_id, username, password_hash, active, created_at, updated_at)
      VALUES (?, 'oldportal', ?, 1, '2026-01-01', '2026-01-01')`).run(clientId, bcrypt.hashSync('portal-pass-123', 4))
  })

  const stored = () => sqlite.prepare("SELECT password_hash FROM users WHERE username = 'olduser'").get().password_hash

  it('is left alone after a wrong password', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ username: 'olduser', password: 'the-wrong-one' })
    expect(res.status).toBe(401)
    expect(stored().startsWith('$2')).toBe(true)
  })

  it('signs in and becomes argon2id, then signs in again', async () => {
    const first = await request(app).post('/api/v1/auth/login').send({ username: 'olduser', password: 'a-long-password' })
    expect(first.status).toBe(200)
    expect(stored().startsWith('$argon2id$')).toBe(true)
    const again = await request(app).post('/api/v1/auth/login').send({ username: 'olduser', password: 'a-long-password' })
    expect(again.status).toBe(200)
  })

  it('does the same for a portal login', () => {
    expect(portal.verifyLogin('oldportal', 'portal-pass-123')).not.toBeNull()
    const hash = sqlite.prepare("SELECT password_hash FROM client_portal_accounts WHERE username = 'oldportal'").get().password_hash
    expect(hash.startsWith('$argon2id$')).toBe(true)
    expect(portal.verifyLogin('oldportal', 'portal-pass-123')).not.toBeNull()
    expect(portal.verifyLogin('oldportal', 'the-wrong-one')).toBeNull()
  })
})
