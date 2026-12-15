import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import request from 'supertest'
import { freshDb } from './helpers/db.js'

let app

beforeAll(async () => {
  await freshDb()
  const { seed } = await import('../server/db/seed.js')
  seed()
  const { createApp } = await import('../server/app.js')
  app = createApp()
})

async function login () {
  const agent = request.agent(app)
  const res = await agent.post('/api/v1/auth/login').send({ username: 'admin', password: 'changeme' })
  return { agent, csrf: res.body.data.csrf_token, body: res.body.data }
}

describe('theme preference (Auto / Light / Dark)', () => {
  it('starts as auto on sign-in and on /me', async () => {
    const { agent, body } = await login()
    expect(body.theme).toBe('auto')
    const me = await agent.get('/api/v1/auth/me')
    expect(me.body.data.theme).toBe('auto')
  })

  it('saves a choice to the account and returns it on the next sign-in', async () => {
    const { agent, csrf } = await login()
    const put = await agent.put('/api/v1/auth/preferences').set('x-csrf-token', csrf).send({ theme: 'dark' })
    expect(put.status).toBe(200)
    expect(put.body.data.theme).toBe('dark')
    const me = await agent.get('/api/v1/auth/me')
    expect(me.body.data.theme).toBe('dark')
    const again = await login()
    expect(again.body.theme).toBe('dark')
    await agent.put('/api/v1/auth/preferences').set('x-csrf-token', csrf).send({ theme: 'auto' })
  })

  it('refuses anything but auto, light or dark', async () => {
    const { agent, csrf } = await login()
    const res = await agent.put('/api/v1/auth/preferences').set('x-csrf-token', csrf).send({ theme: 'purple' })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe('VALIDATION_ERROR')
  })

  it('needs a session and a CSRF token', async () => {
    const anon = await request(app).put('/api/v1/auth/preferences').send({ theme: 'light' })
    // CSRF runs before the session check, so an anonymous call is refused either way.
    expect([401, 403]).toContain(anon.status)
    const { agent } = await login()
    const noCsrf = await agent.put('/api/v1/auth/preferences').send({ theme: 'light' })
    expect(noCsrf.status).toBe(403)
  })
})

describe('sign-in errors', () => {
  it('says the same thing for an unknown username and a wrong password', async () => {
    const unknown = await request(app).post('/api/v1/auth/login').send({ username: 'nobody-here', password: 'wrong-password' })
    const wrong = await request(app).post('/api/v1/auth/login').send({ username: 'admin', password: 'wrong-password' })
    expect(unknown.status).toBe(401)
    expect(wrong.status).toBe(401)
    expect(unknown.body.error.message).toBe('That username or password is wrong')
    expect(wrong.body.error.message).toBe(unknown.body.error.message)
  })
})

describe('applyTheme (browser side)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  function stubBrowser () {
    const store = new Map()
    vi.stubGlobal('localStorage', {
      getItem: k => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: k => store.delete(k)
    })
    const attrs = new Map()
    const root = {
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: k => attrs.delete(k),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null)
    }
    // Vue's runtime-dom makes a template element when it loads.
    vi.stubGlobal('document', { documentElement: root, querySelectorAll: () => [], createElement: () => ({}) })
    return { store, root }
  }

  it('sets data-theme for light or dark and clears it for auto', async () => {
    const { store, root } = stubBrowser()
    const { applyTheme, readStored, THEME_KEY } = await import('../src/composables/useTheme.js')
    applyTheme('dark')
    expect(root.getAttribute('data-theme')).toBe('dark')
    expect(store.get(THEME_KEY)).toBe('dark')
    expect(readStored()).toBe('dark')
    applyTheme('auto')
    expect(root.getAttribute('data-theme')).toBe(null)
    expect(store.has(THEME_KEY)).toBe(false)
    applyTheme('nonsense')
    expect(readStored()).toBe('auto')
  })
})
