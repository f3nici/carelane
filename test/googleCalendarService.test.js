import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest'
import { freshDb } from './helpers/db.js'

let gcal, settingsService, sqlite, clientId, workerId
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
    return { ok: true, status: 200, json: async () => ({ id: `evt-${++n}` }) }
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
