import { describe, it, expect } from 'vitest'
import { dateInZone, calendarDay, setAppTimeZone, appTimeZone, today, formatTime } from '../src/utils/time.js'
import { shareWrite, trackWrite, onWritesChange, writesRunning, newIdempotencyKey } from '../src/composables/inflight.js'

describe('browser dates follow the app time zone (STANDARDS.md 10)', () => {
  it('reads today in Perth, not UTC, just after midnight at a month end', () => {
    // 00:30 on 1 Feb in Perth is still 31 Jan in UTC.
    const ms = Date.parse('2026-01-31T16:30:00Z')
    expect(dateInZone(ms, 'Australia/Perth')).toBe('2026-02-01')
    expect(dateInZone(ms, 'UTC')).toBe('2026-01-31')
    // One minute before Perth midnight stays on the last day of the month.
    expect(dateInZone(Date.parse('2026-01-31T15:59:00Z'), 'Australia/Perth')).toBe('2026-01-31')
  })

  it('uses the zone the server sent, and ignores one it does not know', () => {
    setAppTimeZone('Australia/Perth')
    expect(appTimeZone()).toBe('Australia/Perth')
    setAppTimeZone('Mars/Olympus')
    expect(appTimeZone()).toBe('Australia/Perth')
    expect(today(Date.parse('2026-12-31T16:10:00Z'))).toBe('2027-01-01')
    expect(formatTime('2026-12-31T16:10:00Z')).toMatch(/^12:10\s?am$/i)
  })

  it('takes a calendar cell date from its own day, not its UTC instant', () => {
    // vue-cal hands over local midnight; east of UTC that instant is the day before.
    const cell = new Date(2026, 1, 1, 0, 0, 0)
    expect(calendarDay(cell)).toBe('2026-02-01')
  })
})

describe('writes in flight save once', () => {
  it('joins an identical write that is still running', async () => {
    let calls = 0
    let release
    const run = () => { calls++; return new Promise(resolve => { release = resolve }) }
    const a = shareWrite('post', '/shifts', { body: 'x' }, run)
    const b = shareWrite('post', '/shifts', { body: 'x' }, run)
    expect(b).toBe(a)
    release('done')
    expect(await a).toBe('done')
    expect(calls).toBe(1)
    // Once settled, the same write may run again (a deliberate second save).
    await shareWrite('post', '/shifts', { body: 'x' }, async () => { calls++ })
    expect(calls).toBe(2)
  })

  it('tells the page while a write runs', async () => {
    const seen = []
    const off = onWritesChange(busy => seen.push(busy))
    let release
    const p = trackWrite(() => new Promise(resolve => { release = resolve }))
    expect(writesRunning()).toBe(true)
    release()
    await p
    expect(writesRunning()).toBe(false)
    off()
    expect(seen).toEqual([true, false])
  })

  it('makes keys the server accepts', () => {
    const key = newIdempotencyKey()
    expect(key).toMatch(/^[A-Za-z0-9._:-]{8,100}$/)
    expect(newIdempotencyKey()).not.toBe(key)
  })
})
