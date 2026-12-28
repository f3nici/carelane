import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest'
import request from 'supertest'
import { freshDb } from './helpers/db.js'

// STANDARDS.md section 10 against the real routes: input, two devices, time
// zone, and saving once on a dropped connection.

let app, sqlite, settings, scheduleService, migrateModule
let admin, clientId

async function loginAgent (username, password) {
  const agent = request.agent(app)
  const res = await agent.post('/api/v1/auth/login').send({ username, password })
  return { agent, csrf: res.body.data?.csrf_token, res }
}

beforeAll(async () => {
  ({ sqlite } = await freshDb())
  const { seed } = await import('../server/db/seed.js')
  seed()
  const { createApp } = await import('../server/app.js')
  app = createApp()
  settings = await import('../server/services/settingsService.js')
  scheduleService = await import('../server/services/scheduleService.js')
  migrateModule = await import('../server/db/migrate.js')
  admin = await loginAgent('admin', 'changeme')
  const c = await admin.agent.post('/api/v1/clients').set('x-csrf-token', admin.csrf)
    .send({ first_name: 'Noor', last_name: 'Haddad', ndis_number: '432000001' })
  clientId = c.body.data.id
})

/** Pretend the clock reads `iso` (only Date is faked; timers stay real). */
function clockAt (iso) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(iso))
}

/** Let a millisecond pass so two saves never share an updated_at. */
const tick = () => new Promise(resolve => setTimeout(resolve, 5))

afterEach(() => {
  vi.useRealTimers()
  settings.updateSettings({ google_calendar_timezone: 'UTC' })
})

describe('input', () => {
  it('refuses a blank name with a plain message', async () => {
    const res = await admin.agent.post('/api/v1/clients').set('x-csrf-token', admin.csrf)
      .send({ first_name: '   ', last_name: 'Smith' })
    expect(res.status).toBe(400)
    expect(res.body.error.message).toBe("First name can't be empty")
  })

  it('saves and shows emoji and right-to-left names as typed', async () => {
    const res = await admin.agent.post('/api/v1/clients').set('x-csrf-token', admin.csrf)
      .send({ first_name: 'نور', last_name: 'Kangaroo 🦘', email: 'noor+care@privaterelay.appleid.com' })
    expect(res.status).toBe(201)
    const read = await admin.agent.get(`/api/v1/clients/${res.body.data.id}`)
    expect(read.body.data.first_name).toBe('نور')
    expect(read.body.data.last_name).toBe('Kangaroo 🦘')
    expect(read.body.data.email).toBe('noor+care@privaterelay.appleid.com')
  })

  it('treats usernames that differ only by case as the same login', async () => {
    const first = await admin.agent.post('/api/v1/users').set('x-csrf-token', admin.csrf)
      .send({ username: 'sam.worker', display_name: 'Sam', password: 'worker-pass-123', role: 'worker' })
    expect(first.status).toBe(201)
    const again = await admin.agent.post('/api/v1/users').set('x-csrf-token', admin.csrf)
      .send({ username: 'Sam.Worker', display_name: 'Sam again', password: 'worker-pass-123', role: 'worker' })
    expect(again.status).toBe(409)
    expect(again.body.error.message).toBe('That username is already in use')
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE username = 'sam.worker' COLLATE NOCASE").get().n).toBe(1)
    // The database refuses it too, not only the route.
    expect(() => sqlite.prepare("INSERT INTO users (username, password_hash) VALUES ('SAM.WORKER', 'x')").run()).toThrow()
    const login = await loginAgent('SAM.Worker', 'worker-pass-123')
    expect(login.res.status).toBe(200)
  })

  it('keeps spaces inside a password and refuses one of only spaces', async () => {
    await admin.agent.post('/api/v1/users').set('x-csrf-token', admin.csrf)
      .send({ username: 'spacey', display_name: 'Spacey', password: 'first-pass-123', role: 'worker' })
    const spacey = await loginAgent('spacey', 'first-pass-123')
    const blank = await spacey.agent.post('/api/v1/auth/change-password').set('x-csrf-token', spacey.csrf)
      .send({ current_password: 'first-pass-123', new_password: '            ' })
    expect(blank.status).toBe(400)
    expect(blank.body.error.message).toBe("New password can't be only spaces")
    const ok = await spacey.agent.post('/api/v1/auth/change-password').set('x-csrf-token', spacey.csrf)
      .send({ current_password: 'first-pass-123', new_password: '  two words here  ' })
    expect(ok.status).toBe(200)
    expect((await loginAgent('spacey', 'two words here')).res.status).toBe(401)
    expect((await loginAgent('spacey', '  two words here  ')).res.status).toBe(200)
  })
})

describe('migration for unique usernames', () => {
  it('skips the index, and keeps every row, when old rows already clash', () => {
    sqlite.exec("CREATE TABLE clash_test (username TEXT); INSERT INTO clash_test VALUES ('Sam'), ('sam')")
    expect(migrateModule.ensureNoCaseUnique('clash_test', 'username', 'idx_clash_test_nocase')).toBe(false)
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM clash_test').get().n).toBe(2)
    sqlite.exec("DELETE FROM clash_test WHERE username = 'Sam'")
    expect(migrateModule.ensureNoCaseUnique('clash_test', 'username', 'idx_clash_test_nocase')).toBe(true)
    expect(() => sqlite.prepare("INSERT INTO clash_test VALUES ('SAM')").run()).toThrow()
  })
})

describe('two devices', () => {
  it('ends the other sessions when the password changes', async () => {
    await admin.agent.post('/api/v1/users').set('x-csrf-token', admin.csrf)
      .send({ username: 'twodevices', display_name: 'Two', password: 'device-pass-123', role: 'worker' })
    const phone = await loginAgent('twodevices', 'device-pass-123')
    const laptop = await loginAgent('twodevices', 'device-pass-123')
    expect((await laptop.agent.get('/api/v1/auth/me')).status).toBe(200)
    const change = await phone.agent.post('/api/v1/auth/change-password').set('x-csrf-token', phone.csrf)
      .send({ current_password: 'device-pass-123', new_password: 'device-pass-456' })
    expect(change.status).toBe(200)
    expect((await laptop.agent.get('/api/v1/auth/me')).status).toBe(401)
    expect((await phone.agent.get('/api/v1/auth/me')).status).toBe(200)
  })

  it('refuses a roster edit from a stale page instead of undoing the other one', async () => {
    const created = await admin.agent.post('/api/v1/schedule').set('x-csrf-token', admin.csrf)
      .send({ client_id: clientId, scheduled_date: '2026-12-30', start_time: '09:00', end_time: '11:00' })
    const loaded = created.body.data
    await tick()
    // Device A saves first.
    const a = await admin.agent.put(`/api/v1/schedule/${loaded.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${loaded.updated_at}"`).send({ start_time: '10:00' })
    expect(a.status).toBe(200)
    await tick()
    // Device B still has the old page.
    const b = await admin.agent.put(`/api/v1/schedule/${loaded.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${loaded.updated_at}"`).send({ start_time: '13:00' })
    expect(b.status).toBe(409)
    expect(b.body.error.code).toBe('STALE_EDIT')
    expect(b.body.error.message).toBe('This changed on another device, reload to see it')
    expect((await admin.agent.get(`/api/v1/schedule/${loaded.id}`)).body.data.start_time).toBe('10:00')
    // After a reload the edit goes through.
    const c = await admin.agent.put(`/api/v1/schedule/${loaded.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${a.body.data.updated_at}"`).send({ start_time: '13:00' })
    expect(c.status).toBe(200)
  })

  it('checks shift notes, participants and series the same way', async () => {
    const note = (await admin.agent.post('/api/v1/shifts').set('x-csrf-token', admin.csrf)
      .send({ client_id: clientId, shift_date: '2026-12-28', body: 'First' })).body.data
    await tick()
    await admin.agent.put(`/api/v1/shifts/${note.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${note.updated_at}"`).send({ body: 'Edited on the phone' })
    const staleNote = await admin.agent.put(`/api/v1/shifts/${note.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${note.updated_at}"`).send({ body: 'Edited on the laptop' })
    expect(staleNote.status).toBe(409)

    const client = (await admin.agent.get(`/api/v1/clients/${clientId}`)).body.data
    await tick()
    await admin.agent.put(`/api/v1/clients/${clientId}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${client.updated_at}"`).send({ suburb: 'Kwinana' })
    const staleClient = await admin.agent.put(`/api/v1/clients/${clientId}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${client.updated_at}"`).send({ suburb: 'Rockingham' })
    expect(staleClient.status).toBe(409)

    const series = (await admin.agent.post('/api/v1/schedule/recurrences').set('x-csrf-token', admin.csrf)
      .send({ client_id: clientId, frequency: 'weekly', start_date: '2027-01-04' })).body.data
    await tick()
    await admin.agent.put(`/api/v1/schedule/recurrences/${series.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${series.updated_at}"`).send({ location: 'Home' })
    const staleSeries = await admin.agent.put(`/api/v1/schedule/recurrences/${series.id}`).set('x-csrf-token', admin.csrf)
      .set('If-Match', `"${series.updated_at}"`).send({ location: 'Library' })
    expect(staleSeries.status).toBe(409)
  })

  it('still accepts an edit sent without a version (API clients, the app)', async () => {
    const res = await admin.agent.put(`/api/v1/clients/${clientId}`).set('x-csrf-token', admin.csrf).send({ suburb: 'Leda' })
    expect(res.status).toBe(200)
  })
})

describe('connection: a retried save is stored once', () => {
  it('replays the first reply for the same Idempotency-Key', async () => {
    const before = sqlite.prepare('SELECT COUNT(*) AS n FROM shift_notes').get().n
    const send = () => admin.agent.post('/api/v1/shifts').set('x-csrf-token', admin.csrf)
      .set('Idempotency-Key', 'offline-note-0001')
      .send({ client_id: clientId, shift_date: '2026-12-28', body: 'Captured with no signal' })
    const first = await send()
    const second = await send()
    expect(first.status).toBe(201)
    expect(second.status).toBe(201)
    expect(second.body.data.id).toBe(first.body.data.id)
    expect(second.headers['idempotent-replay']).toBe('true')
    expect(sqlite.prepare('SELECT COUNT(*) AS n FROM shift_notes').get().n).toBe(before + 1)
    // The kept reply holds participant data, so it is encrypted at rest.
    expect(sqlite.prepare("SELECT body FROM idempotency_keys WHERE key = 'offline-note-0001'").get().body).toMatch(/^enc:/)
  })

  it('forgets a key whose save failed, so a fixed retry runs', async () => {
    const bad = await admin.agent.post('/api/v1/shifts').set('x-csrf-token', admin.csrf)
      .set('Idempotency-Key', 'offline-note-0002').send({ client_id: clientId, shift_date: 'not-a-date' })
    expect(bad.status).toBe(400)
    const good = await admin.agent.post('/api/v1/shifts').set('x-csrf-token', admin.csrf)
      .set('Idempotency-Key', 'offline-note-0002').send({ client_id: clientId, shift_date: '2026-12-28' })
    expect(good.status).toBe(201)
  })
})

describe('time zone (Australia/Perth)', () => {
  it('sends the app time zone to the browser', async () => {
    settings.updateSettings({ google_calendar_timezone: 'Australia/Perth' })
    const me = await admin.agent.get('/api/v1/auth/me')
    expect(me.body.data.time_zone).toBe('Australia/Perth')
  })

  it("takes today from Perth's clock near midnight at a month end", () => {
    settings.updateSettings({ google_calendar_timezone: 'Australia/Perth' })
    clockAt('2026-01-31T15:59:00Z') // 11:59 pm, 31 Jan in Perth
    expect(settings.today()).toBe('2026-01-31')
    clockAt('2026-01-31T16:01:00Z') // 12:01 am, 1 Feb in Perth (UTC is still 31 Jan)
    expect(settings.today()).toBe('2026-02-01')
    expect(settings.today(28)).toBe('2026-03-01')
  })

  it('drops a shift from upcoming once its Perth day is over', async () => {
    settings.updateSettings({ google_calendar_timezone: 'Australia/Perth' })
    const created = await admin.agent.post('/api/v1/schedule').set('x-csrf-token', admin.csrf)
      .send({ client_id: clientId, scheduled_date: '2026-01-31', start_time: '20:00', end_time: '22:00' })
    const id = created.body.data.id
    clockAt('2026-01-31T15:00:00Z') // 11 pm Perth, still 31 Jan
    expect(scheduleService.upcomingScheduled(7).some(s => s.id === id)).toBe(true)
    clockAt('2026-01-31T16:30:00Z') // 12:30 am Perth, 1 Feb
    expect(scheduleService.upcomingScheduled(7).some(s => s.id === id)).toBe(false)
  })

  it('stamps a clock-in just after midnight with the Perth time', () => {
    settings.updateSettings({ google_calendar_timezone: 'Australia/Perth' })
    const s = scheduleService.createScheduled({ client_id: clientId, scheduled_date: '2026-02-01', start_time: '00:00', end_time: '02:00' }, 1)
    sqlite.prepare("UPDATE scheduled_shifts SET status = 'in_progress', clock_in_at = '2026-01-31T16:05:00.000Z' WHERE id = ?").run(s.id)
    const prefill = scheduleService.notePrefill(s.id)
    expect(prefill.start_time).toBe('00:05')
    expect(prefill.shift_date).toBe('2026-02-01')
  })
})
