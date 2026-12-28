import { ApiError } from './errorHandler.js'

// Field names that read badly when only the underscores are swapped.
const LABELS = {
  ndis_number: 'NDIS number',
  abn: 'ABN',
  server_url: 'Server URL',
  client_id: 'Participant',
  worker_id: 'Support worker',
  billing_code_id: 'Billing code',
  token: 'Code'
}

/**
 * A readable name for a field path, e.g. `first_name` → "First name".
 * @param {Array<string|number>} path
 * @returns {string}
 */
function labelFor (path) {
  const key = [...path].reverse().find(p => typeof p === 'string')
  if (!key) return 'This'
  if (LABELS[key]) return LABELS[key]
  const words = key.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

// Zod's own messages start like this; anything else was written in a schema.
const LIBRARY_MESSAGE = /^(Too small|Too big|Invalid|Expected|Required)\b/

/**
 * Turn one Zod issue into a plain sentence a person can act on (STANDARDS.md 9).
 * A message written in the schema is kept; Zod's own wording never reaches a user.
 * @param {{code:string, path:Array<string|number>, message:string, minimum?:number, maximum?:number, origin?:string, format?:string}} issue
 * @returns {string}
 */
export function friendlyIssue (issue) {
  const label = labelFor(issue.path || [])
  if (issue.message && !LIBRARY_MESSAGE.test(issue.message)) {
    const first = issue.message.charAt(0)
    return first === first.toUpperCase() ? issue.message : `${label} ${issue.message}`
  }
  const min = Number(issue.minimum)
  const max = Number(issue.maximum)
  switch (issue.code) {
    case 'too_small':
      if (issue.origin === 'string') return min <= 1 ? `${label} can't be empty` : `${label} must be at least ${min} characters`
      if (issue.origin === 'array') return `${label} needs at least ${min}`
      return `${label} must be at least ${min}`
    case 'too_big':
      if (issue.origin === 'string') return `${label} is too long. Keep it to ${max.toLocaleString('en-AU')} characters or fewer`
      if (issue.origin === 'array') return `${label} has too many items (at most ${max.toLocaleString('en-AU')})`
      return `${label} must be ${max.toLocaleString('en-AU')} or less`
    case 'invalid_type':
      return /received (undefined|null)/.test(issue.message || '') ? `${label} is required` : `${label} is not valid`
    case 'invalid_value':
      return `${label} is not one of the choices`
    case 'invalid_format':
      return issue.format === 'email' ? `${label} must be an email address` : `${label} is not in the right format`
    default:
      return `${label} is not valid`
  }
}

/**
 * Build the 400 error for a failed parse: the first problem as the message,
 * every problem in `details`.
 * @param {import('zod').ZodError} error
 * @returns {ApiError}
 */
function validationError (error) {
  const details = error.issues.map(i => ({ path: i.path.join('.'), message: friendlyIssue(i) }))
  return new ApiError(400, 'VALIDATION_ERROR', details[0]?.message || 'Check the form and try again', details)
}

/**
 * Zod validation middleware factory. Parses `req.body` (or query) against the
 * schema and replaces it with the parsed value.
 * @param {import('zod').ZodTypeAny} schema
 * @param {'body'|'query'} [source]
 */
export function validate (schema, source = 'body') {
  return (req, res, next) => {
    const result = schema.safeParse(req[source])
    if (!result.success) return next(validationError(result.error))
    if (source === 'body') req.body = result.data
    else req.validatedQuery = result.data
    next()
  }
}

/**
 * Partial-update validation. Parses against `schema.partial()` but keeps only
 * the keys the caller actually sent — Zod still applies `.default()` values
 * for absent keys, which would otherwise silently reset flags like
 * `finalised`/`status` on unrelated updates.
 * @param {import('zod').ZodObject} schema
 */
export function validatePartial (schema) {
  return (req, res, next) => {
    const provided = new Set(Object.keys(req.body || {}))
    const result = schema.partial().safeParse(req.body)
    if (!result.success) return next(validationError(result.error))
    req.body = Object.fromEntries(Object.entries(result.data).filter(([k]) => provided.has(k)))
    next()
  }
}
