import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { freshDb } from './helpers/db.js'

let gcal, settingsService, sqlite, ctx, clientId, workerId
let fetchMock

const ts = () => new Date().toISOString()
// Australia/Perth is UTC+8 with no DST, so these instants are fixed local times.
const PERTH_0759 = new Date('2026-07-14T23:59:00Z') // 2026-07-15 07:59 local
const PERTH_0800 = new Date('2026-07-15T00:00:00Z') // 2026-07-15 08:00 local
const PERTH_1500 = new Date('2026-07-15T07:00:00Z') // 2026-07-15 15:00 local
const PERTH_NEXT = new Date('2026-07-16T00:05:00Z') // 2026-07-16 08:05 local

/** Insert a scheduled shift and return its id. */
function shift (date, over = {}) {
  const row = { status: 'scheduled', google_event_id: null, deleted_at: null, ...over }
  return sqlite.prepare(
    `INSERT INTO scheduled_shifts (client_id, worker_id, scheduled_date, start_time, end_time, status, google_event_id, deleted_at, created_at)
     VALUES (?, ?, ?, '09:00', '11:00', ?, ?, ?, ?)`
  ).run(clientId, workerId, date, row.status, row.google_event_id, row.deleted_at, ts()).lastInsertRowid
}

const eventId = id => sqlite.prepare('SELECT google_event_id FROM scheduled_shifts WHERE id = ?').get(id).google_event_id
/** Calendar API calls only (the OAuth token refresh is cached and incidental). */
const eventCalls = () => fetchMock.mock.calls.filter(([url]) => url.includes('/calendar/v3/'))

beforeAll(async () => {
  process.env.GOOGLE_CLIENT_ID = 'test-client-id'
  process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret'
  ;({ sqlite } = await freshDb())
  settingsService = await import('../server/services/settingsService.js')
  const { encrypt } = await import('../server/services/cryptoService.js')
  gcal = await import('../server/services/googleCalendarService.js')
  ;({ ctx } = await import('../server/services/_core.js'))

  // Connected: a stored (encrypted) refresh token.
  sqlite.prepare("INSERT INTO settings (key, value) VALUES ('google_refresh_token_enc', ?)").run(encrypt('refresh-token'))
  workerId = sqlite.prepare("INSERT INTO users (username, password_hash, role) VALUES ('w', 'x', 'admin')").run().lastInsertRowid
  clientId = sqlite.prepare("INSERT INTO clients (first_name, last_name, preferred_name, active, created_at) VALUES ('Ada', 'Lovelace', 'Ada', 1, ?)").run(ts()).lastInsertRowid
})

beforeEach(() => {
  let n = 0
  fetchMock = vi.fn(async (url, opts = {}) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) }
    }
    if (opts.method === 'DELETE') return { ok: true, status: 204, json: async () => ({}) }
    // An update keeps the event's id; a create gets a new one.
    const id = opts.method === 'PUT' ? decodeURIComponent(url.split('/').pop()) : `evt-${++n}`
    return { ok: true, status: 200, json: async () => ({ id }) }
  })
  global.fetch = fetchMock
  sqlite.exec('DELETE FROM scheduled_shifts')
  settingsService.updateSettings({
    google_calendar_enabled: 1,
    google_calendar_timezone: 'Australia/Perth',
    google_last_daily_sync_date: null,
    google_last_sync_error: null
  })
})

describe('googleCalendarService daily sync', () => {
  it('runs at 08:00 operator time', () => {
    expect(gcal.DAILY_SYNC_TIME).toBe('08:00')
    expect(gcal.status().daily_sync_time).toBe('08:00')
  })

  it('does nothing before 08:00 local time', async () => {
    shift('2026-07-15')
    expect(await gcal.maybeRunDailySync(PERTH_0759)).toBe(null)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(settingsService.getSetting('google_last_daily_sync_date')).toBe(null)
  })

  it('pushes upcoming shifts, prunes stale events and skips the past', async () => {
    const past = shift('2026-07-10')
    const today = shift('2026-07-15')
    const future = shift('2026-07-20')
    const cancelled = shift('2026-07-21', { status: 'cancelled', google_event_id: 'evt-stale' })
    shift('2026-07-22', { status: 'cancelled' }) // never pushed: nothing to do

    const res = await gcal.maybeRunDailySync(PERTH_0800)
    expect(res).toMatchObject({ ok: true, total: 3, synced: 3, failed: 0 })

    const calls = eventCalls()
    expect(calls.filter(([, o]) => o.method === 'POST')).toHaveLength(2)
    const del = calls.filter(([, o]) => o.method === 'DELETE')
    expect(del).toHaveLength(1)
    expect(del[0][0]).toMatch(/\/events\/evt-stale$/)

    expect(eventId(today)).toMatch(/^evt-/)
    expect(eventId(future)).toMatch(/^evt-/)
    expect(eventId(past)).toBe(null)
    expect(eventId(cancelled)).toBe(null)
    expect(settingsService.getSetting('google_last_daily_sync_date')).toBe('2026-07-15')
    expect(gcal.status().last_daily_sync_date).toBe('2026-07-15')
  })

  it('runs once per local day and again the next morning', async () => {
    shift('2026-07-15')
    expect(await gcal.maybeRunDailySync(PERTH_0800)).not.toBe(null)
    fetchMock.mockClear()

    expect(await gcal.maybeRunDailySync(PERTH_1500)).toBe(null)
    expect(fetchMock).not.toHaveBeenCalled()

    const next = await gcal.maybeRunDailySync(PERTH_NEXT)
    expect(next).not.toBe(null)
    expect(settingsService.getSetting('google_last_daily_sync_date')).toBe('2026-07-16')
  })

  it('catches up later the same day if 08:00 was missed', async () => {
    shift('2026-07-15')
    const res = await gcal.maybeRunDailySync(PERTH_1500)
    expect(res).toMatchObject({ ok: true, total: 1 })
  })

  it('is a no-op while sync is switched off', async () => {
    shift('2026-07-15')
    settingsService.updateSettings({ google_calendar_enabled: 0 })
    expect(await gcal.maybeRunDailySync(PERTH_0800)).toBe(null)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(settingsService.getSetting('google_last_daily_sync_date')).toBe(null)
  })

  it('flags an invalid timezone instead of syncing', async () => {
    shift('2026-07-15')
    settingsService.updateSettings({ google_calendar_timezone: 'Mars/Olympus' })
    expect(await gcal.maybeRunDailySync(PERTH_0800)).toBe(null)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(gcal.status().last_sync_error.error).toMatch(/not a valid timezone/)
  })

  it('re-pushes the next 60 days, but further out only fills gaps', async () => {
    // 60 days after 2026-07-15 is 2026-09-13.
    const near = shift('2026-09-13', { google_event_id: 'evt-near' })
    const farSynced = shift('2026-12-01', { google_event_id: 'evt-far' })
    const farMissing = shift('2026-12-02')
    shift('2026-12-03', { status: 'cancelled', google_event_id: 'evt-far-stale' })

    const res = await gcal.maybeRunDailySync(PERTH_0800)
    expect(res).toMatchObject({ ok: true, total: 3, synced: 3 })

    const calls = eventCalls()
    expect(calls.filter(([, o]) => o.method === 'PUT').map(([u]) => u)).toEqual([expect.stringMatching(/\/events\/evt-near$/)])
    expect(calls.filter(([, o]) => o.method === 'POST')).toHaveLength(1)
    expect(calls.filter(([, o]) => o.method === 'DELETE').map(([u]) => u)).toEqual([expect.stringMatching(/\/events\/evt-far-stale$/)])
    expect(eventId(near)).toBe('evt-near')
    expect(eventId(farSynced)).toBe('evt-far')
    expect(eventId(farMissing)).toMatch(/^evt-/)
  })

  it('records failures on the sync-error banner', async () => {
    shift('2026-07-15')
    global.fetch = vi.fn(async (url) => url.startsWith('https://oauth2.googleapis.com/token')
      ? { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) }
      : { ok: false, status: 500, json: async () => ({}) })
    const res = await gcal.maybeRunDailySync(PERTH_0800)
    expect(res).toMatchObject({ ok: false, total: 1, failed: 1 })
    expect(gcal.status().last_sync_error.error).toMatch(/1 of 1 shift/)
  })
})

describe('googleCalendarService.syncAll (manual)', () => {
  it('still covers past shifts when no start date is given', async () => {
    const past = shift('2026-07-10')
    const future = shift('2026-07-20')
    const res = await gcal.syncAll()
    expect(res).toMatchObject({ ok: true, total: 2, synced: 2 })
    expect(eventId(past)).toMatch(/^evt-/)
    expect(eventId(future)).toMatch(/^evt-/)
  })
})

describe('googleCalendarService roster pushes', () => {
  it('sends pushes from roster changes to Google one at a time', async () => {
    let inFlight = 0
    let maxInFlight = 0
    let n = 0
    global.fetch = vi.fn(async (url) => {
      inFlight++
      maxInFlight = Math.max(maxInFlight, inFlight)
      await new Promise(resolve => setTimeout(resolve, 5))
      inFlight--
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) }
      }
      return { ok: true, status: 200, json: async () => ({ id: `evt-q${++n}` }) }
    })
    const ids = ['2026-08-03', '2026-08-10', '2026-08-17', '2026-08-24', '2026-08-31'].map(d => shift(d))
    // As a new series does: fire-and-forget, all at once.
    await Promise.all(ids.map(id => ctx.googleCalendar.syncScheduledShift({ id })))
    expect(maxInFlight).toBe(1)
    expect(ids.every(id => /^evt-q/.test(eventId(id)))).toBe(true)
  })

  it('skips a queued push for a shift removed before its turn', async () => {
    const id = shift('2026-08-03')
    const pending = ctx.googleCalendar.syncScheduledShift({ id })
    sqlite.prepare('DELETE FROM scheduled_shifts WHERE id = ?').run(id)
    await pending
    expect(eventCalls()).toHaveLength(0)
  })

  it('takes back an event created for a shift removed while the push was in flight', async () => {
    const id = shift('2026-08-03')
    global.fetch = fetchMock = vi.fn(async (url, opts = {}) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return { ok: true, status: 200, json: async () => ({ access_token: 'access', expires_in: 3600 }) }
      }
      if (opts.method === 'POST') {
        // A series edit drops the occurrence while Google is creating its event.
        sqlite.prepare('DELETE FROM scheduled_shifts WHERE id = ?').run(id)
        return { ok: true, status: 200, json: async () => ({ id: 'evt-orphan' }) }
      }
      return { ok: true, status: 204, json: async () => ({}) }
    })
    await ctx.googleCalendar.syncScheduledShift({ id })
    const del = eventCalls().filter(([, o]) => o.method === 'DELETE')
    expect(del.map(([u]) => u)).toEqual([expect.stringMatching(/\/events\/evt-orphan$/)])
  })

  it('removes the event an earlier queued push gave the shift', async () => {
    const id = shift('2026-08-03')
    // The removal was queued with a row read before the create had stored its event id.
    const staleRow = sqlite.prepare('SELECT * FROM scheduled_shifts WHERE id = ?').get(id)
    await ctx.googleCalendar.syncScheduledShift({ id })
    const created = eventId(id)
    expect(created).toMatch(/^evt-/)
    sqlite.prepare("UPDATE scheduled_shifts SET status = 'cancelled' WHERE id = ?").run(id)
    await ctx.googleCalendar.removeScheduledShift(staleRow)
    const del = eventCalls().filter(([, o]) => o.method === 'DELETE')
    expect(del.map(([u]) => u)).toEqual([expect.stringMatching(new RegExp(`/events/${created}$`))])
    expect(eventId(id)).toBe(null)
  })
})

describe('googleCalendarService event times', () => {
  it('ends an overnight shift on the following day', async () => {
    const id = sqlite.prepare(
      `INSERT INTO scheduled_shifts (client_id, worker_id, scheduled_date, start_time, end_time, status, created_at)
       VALUES (?, ?, '2026-07-15', '22:00', '06:00', 'scheduled', ?)`
    ).run(clientId, workerId, ts()).lastInsertRowid
    const row = sqlite.prepare('SELECT * FROM scheduled_shifts WHERE id = ?').get(id)
    const res = await gcal.syncScheduledShift(row)
    expect(res.ok).toBe(true)
    const body = JSON.parse(eventCalls()[0][1].body)
    expect(body.start.dateTime).toBe('2026-07-15T22:00:00')
    // Google rejects an event whose end precedes its start.
    expect(body.end.dateTime).toBe('2026-07-16T06:00:00')
  })
})
