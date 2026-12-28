import { Router } from 'express'
import crypto from 'node:crypto'
import { validate, validatePartial } from '../middleware/validate.js'
import { scheduledShiftSchema, recurrenceSchema, recurrenceEndSchema, scheduleNoteSchema, googleSettingsSchema } from '../utils/validators.js'
import * as scheduleService from '../services/scheduleService.js'
import * as recurrenceService from '../services/recurrenceService.js'
import * as googleCalendar from '../services/googleCalendarService.js'
import * as calendarFeed from '../services/calendarFeedService.js'
import * as accessService from '../services/accessService.js'
import { requireAdmin, timingSafeStrEqual } from '../middleware/auth.js'
import { rateLimit } from '../middleware/rateLimit.js'
import { updateSettings } from '../services/settingsService.js'
import { logActivity, diffChanges } from '../services/activityService.js'
import { ok } from '../utils/pagination.js'
import { ApiError } from '../middleware/errorHandler.js'
import { assertFresh } from '../middleware/staleEdit.js'

const router = Router()
const id = req => Number(req.params.id)
// Cap on-demand outbound calls to Google so they can't be hammered.
const outboundLimiter = rateLimit({ name: 'google-out', max: 15, windowMs: 60 * 1000 })

/**
 * Rostering a worker to a participant's shift implies they may see that
 * participant's record — otherwise they could create a clock-out note they then
 * can't read back. Ensure the assignment exists (no-op for admins / existing
 * grants) and log it when a new grant is created so the access change is audited.
 * @param {number} workerId
 * @param {number} clientId
 * @param {number} actingUserId
 */
function ensureRosterAccess (workerId, clientId, actingUserId) {
  if (!workerId || !clientId) return
  if (accessService.grantClientAccess(workerId, clientId, actingUserId)) {
    logActivity('user', workerId, actingUserId, 'assignment_auto_granted', { client_id: clientId, reason: 'rostered_shift' })
  }
}

// Roster access control:
//  - Recurring series and the Google Calendar connection are operator config —
//    admin-only.
//  - A support worker sees and acts on only their OWN scheduled shifts. The
//    param guard enforces ownership on every `/:id` route (admins bypass it, so
//    the `/recurrences/:id` and `/google` routes above are unaffected).
router.use('/recurrences', requireAdmin)
router.use('/google', requireAdmin)
router.param('id', (req, res, next, value) => {
  if (req.isAdmin) return next()
  try {
    const shift = scheduleService.getScheduled(Number(value))
    if (shift.worker_id !== req.currentUser.id) throw new ApiError(403, 'FORBIDDEN', "You don't have access to this")
    req.scheduled = shift
    next()
  } catch (err) { next(err) }
})

/**
 * @openapi
 * /schedule:
 *   get: { tags: [Schedule], summary: List scheduled shifts (calendar/roster), filter by date range }
 *   post: { tags: [Schedule], summary: Create a one-off scheduled shift }
 */
router.get('/', (req, res) => {
  // Workers see only their own roster; admins see everyone's.
  const filters = { ...req.query }
  if (!req.isAdmin) filters.worker_id = req.currentUser.id
  res.json(ok(scheduleService.listScheduled(filters)))
})

// Only an admin rosters shifts (and assigns them to a worker).
router.post('/', requireAdmin, validate(scheduledShiftSchema), (req, res) => {
  const shift = scheduleService.createScheduled(req.body, req.session.userId)
  ensureRosterAccess(shift.worker_id, shift.client_id, req.session.userId)
  logActivity('scheduled_shift', shift.id, req.session.userId, 'created', { date: shift.scheduled_date, worker_id: shift.worker_id })
  res.status(201).json(ok(shift))
})

/** Upcoming shifts and the currently clocked-in shift, for the dashboard. */
router.get('/upcoming', (req, res) => {
  const workerId = req.isAdmin ? null : req.currentUser.id
  res.json(ok({
    upcoming: scheduleService.upcomingScheduled(Number(req.query.days) || 14, workerId),
    active: scheduleService.activeShift(workerId)
  }))
})

/* ---- Recurring appointments (defined before /:id) ---- */

/**
 * @openapi
 * /schedule/recurrences:
 *   get: { tags: [Schedule], summary: List recurring-appointment series }
 *   post: { tags: [Schedule], summary: Create a recurring-appointment series }
 */
router.get('/recurrences', (req, res) => {
  res.json(ok(recurrenceService.listRecurrences()))
})

router.post('/recurrences', validate(recurrenceSchema), (req, res) => {
  const rec = recurrenceService.createRecurrence(req.body, req.session.userId)
  ensureRosterAccess(rec.worker_id, rec.client_id, req.session.userId)
  logActivity('shift_recurrence', rec.id, req.session.userId, 'created', { frequency: rec.frequency })
  res.status(201).json(ok(rec))
})

router.get('/recurrences/:id', (req, res) => {
  res.json(ok(recurrenceService.getRecurrence(id(req))))
})

/**
 * @openapi
 * /schedule/recurrences/{id}:
 *   put: { tags: [Schedule], summary: Edit a whole series (regenerates its upcoming occurrences) }
 *   delete: { tags: [Schedule], summary: Delete a series and its upcoming occurrences }
 */

// Editing the series is the "change them all" action: every upcoming occurrence
// is regenerated from the new rule, while worked/cancelled ones stay as history.
router.put('/recurrences/:id', validatePartial(recurrenceSchema), (req, res) => {
  const before = recurrenceService.getRecurrence(id(req))
  assertFresh(req, before.updated_at)
  const rec = recurrenceService.updateRecurrence(id(req), req.body, req.session.userId)
  ensureRosterAccess(rec.worker_id, rec.client_id, req.session.userId)
  logActivity('shift_recurrence', rec.id, req.session.userId, 'updated', {
    changes: diffChanges(before, rec, Object.keys(req.body)),
    occurrences_replaced: rec.occurrences_replaced,
    occurrences_created: rec.occurrences_created
  })
  res.json(ok(rec))
})

/**
 * @openapi
 * /schedule/recurrences/{id}/end:
 *   post: { tags: [Schedule], summary: Stop a series from a date onward, keeping earlier occurrences }
 */

// Stop an open-ended series without erasing the occurrences it already put on
// the roster — the gentler counterpart to DELETE for an indefinite appointment.
router.post('/recurrences/:id/end', validate(recurrenceEndSchema), (req, res) => {
  const rec = recurrenceService.endRecurrence(id(req), req.body.from || undefined)
  logActivity('shift_recurrence', rec.id, req.session.userId, 'ended', {
    until_date: rec.until_date,
    occurrences_removed: rec.occurrences_removed
  })
  res.json(ok(rec))
})

router.delete('/recurrences/:id', (req, res) => {
  const result = recurrenceService.deleteRecurrence(id(req))
  logActivity('shift_recurrence', id(req), req.session.userId, 'deleted', {
    occurrences_removed: result.occurrences_removed
  })
  res.json(ok(result))
})

/* ---- Google Calendar connection (defined before /:id) ---- */

/**
 * @openapi
 * /schedule/google/status:
 *   get: { tags: [Schedule], summary: Google Calendar connection status }
 */
router.get('/google/status', (req, res) => {
  res.json(ok(googleCalendar.status()))
})

/** Begin OAuth: returns the Google consent URL and stashes a CSRF state. */
router.get('/google/connect', (req, res, next) => {
  try {
    const state = crypto.randomBytes(16).toString('hex')
    req.session.googleOauthState = state
    res.json(ok({ url: googleCalendar.getAuthUrl(state) }))
  } catch (err) { next(new ApiError(400, 'GOOGLE_NOT_CONFIGURED', err.message)) }
})

/** OAuth redirect target. Verifies state, stores the token, returns to settings. */
router.get('/google/callback', async (req, res) => {
  const { code, state } = req.query
  // Constant-time compare of the OAuth state nonce (mirrors the CSRF-token check)
  // so it can't be probed byte-by-byte via response timing.
  const stateOk = req.session.googleOauthState && state &&
    timingSafeStrEqual(String(state), req.session.googleOauthState)
  if (!code || !stateOk) {
    return res.redirect('/settings?google=error')
  }
  delete req.session.googleOauthState
  try {
    await googleCalendar.handleCallback(String(code))
    logActivity('google_calendar', null, req.session.userId, 'connected')
    res.redirect('/settings?google=connected')
  } catch {
    res.redirect('/settings?google=error')
  }
})

/** Live health check: confirm the stored credentials can reach the calendar. */
router.post('/google/test', outboundLimiter, async (req, res) => {
  const result = await googleCalendar.testConnection()
  logActivity('google_calendar', null, req.session.userId, 'tested', { ok: result.ok })
  res.json(ok(result))
})

/** Re-sync every active scheduled shift to Google Calendar (manual backfill). */
router.post('/google/sync-all', outboundLimiter, async (req, res) => {
  const result = await googleCalendar.syncAll()
  logActivity('google_calendar', null, req.session.userId, 'sync_all', { synced: result.synced, failed: result.failed })
  res.json(ok(result))
})

/** Dismiss the live sync-error banner (audit-log history is untouched). */
router.post('/google/clear-error', (req, res) => {
  res.json(ok(googleCalendar.clearSyncError()))
})

router.post('/google/disconnect', (req, res) => {
  googleCalendar.disconnect()
  logActivity('google_calendar', null, req.session.userId, 'disconnected')
  res.json(ok(googleCalendar.status()))
})

router.put('/google/settings', validate(googleSettingsSchema), (req, res) => {
  const patch = {}
  if ('enabled' in req.body) patch.google_calendar_enabled = req.body.enabled
  if ('calendar_id' in req.body) patch.google_calendar_id = req.body.calendar_id
  if ('timezone' in req.body) patch.google_calendar_timezone = req.body.timezone
  updateSettings(patch)
  logActivity('google_calendar', null, req.session.userId, 'updated', { keys: Object.keys(patch) })
  res.json(ok(googleCalendar.status()))
})

/* ---- iCal subscription feed (defined before /:id) ---- */

/**
 * @openapi
 * /schedule/calendar-feed:
 *   get: { tags: [Schedule], summary: Get the current user's iCal subscription URL }
 *   post: { tags: [Schedule], summary: Generate or rotate the iCal feed token }
 *   delete: { tags: [Schedule], summary: Disable the iCal feed (revoke the token) }
 */

// Per-user, not operator config: every authenticated user (admin or worker) may
// subscribe to their OWN roster, so these are not behind requireAdmin. The feed
// is scoped to the caller by calendarFeedService.
router.get('/calendar-feed', (req, res) => {
  res.json(ok(calendarFeed.getFeedStatus(req.currentUser, req)))
})

router.post('/calendar-feed/rotate', (req, res) => {
  const status = calendarFeed.rotateToken(req.currentUser, req)
  logActivity('calendar_feed', req.currentUser.id, req.session.userId, 'rotated')
  res.json(ok(status))
})

router.delete('/calendar-feed', (req, res) => {
  const status = calendarFeed.disableFeed(req.currentUser, req)
  logActivity('calendar_feed', req.currentUser.id, req.session.userId, 'disabled')
  res.json(ok(status))
})

/* ---- Single scheduled shift ---- */

router.get('/:id', (req, res) => {
  res.json(ok(scheduleService.getScheduled(id(req))))
})

router.put('/:id', requireAdmin, validatePartial(scheduledShiftSchema), (req, res) => {
  const before = scheduleService.getScheduled(id(req))
  assertFresh(req, before.updated_at)
  const shift = scheduleService.updateScheduled(id(req), req.body, req.session.userId)
  ensureRosterAccess(shift.worker_id, shift.client_id, req.session.userId)
  logActivity('scheduled_shift', shift.id, req.session.userId, 'updated', {
    changes: diffChanges(before, shift, Object.keys(req.body))
  })
  res.json(ok(shift))
})

router.delete('/:id', requireAdmin, (req, res) => {
  scheduleService.deleteScheduled(id(req))
  logActivity('scheduled_shift', id(req), req.session.userId, 'deleted')
  res.json(ok({ deleted: true }))
})

/**
 * @openapi
 * /schedule/{id}/cancel:
 *   post: { tags: [Schedule], summary: Cancel a scheduled shift }
 */
router.post('/:id/cancel', requireAdmin, (req, res) => {
  const shift = scheduleService.cancelScheduled(id(req))
  logActivity('scheduled_shift', shift.id, req.session.userId, 'cancelled')
  res.json(ok(shift))
})

/**
 * @openapi
 * /schedule/{id}/clock-in:
 *   post: { tags: [Schedule], summary: Clock in to a scheduled shift }
 */
router.post('/:id/clock-in', (req, res) => {
  const shift = scheduleService.clockIn(id(req))
  logActivity('scheduled_shift', shift.id, req.session.userId, 'clocked_in')
  res.json(ok(shift))
})

/**
 * @openapi
 * /schedule/{id}/clock-out:
 *   post: { tags: [Schedule], summary: Clock out; returns the prefilled note payload }
 */
router.post('/:id/clock-out', (req, res) => {
  const shift = scheduleService.clockOut(id(req))
  logActivity('scheduled_shift', shift.id, req.session.userId, 'clocked_out')
  res.json(ok({ shift, prefill: scheduleService.notePrefill(shift.id) }))
})

router.get('/:id/note-prefill', (req, res) => {
  res.json(ok(scheduleService.notePrefill(id(req))))
})

/**
 * @openapi
 * /schedule/{id}/note:
 *   post: { tags: [Schedule], summary: Create the shift note for a (clocked-out) scheduled shift }
 */
router.post('/:id/note', validate(scheduleNoteSchema), (req, res) => {
  const result = scheduleService.createNoteFromShift(id(req), req.body, req.session.userId)
  logActivity('shift', result.note.id, req.session.userId, 'created', { from_schedule: id(req), incident: !!result.note.incident_flag })
  res.status(201).json(ok(result))
})

export default router
