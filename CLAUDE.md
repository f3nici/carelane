# CareLane

Self-hosted management tool for an independent NDIS support worker (Australia).
Single operator by default, with scoped admin and support-worker logins. Not a
multi-tenant SaaS. All data is sensitive health information.

Follows the Fenici build standard: read [STANDARDS.md](STANDARDS.md) first. The
detailed architecture is in [docs/02-architecture.md](docs/02-architecture.md);
decisions are in [docs/10-decisions.md](docs/10-decisions.md).

Licence: PolyForm Noncommercial 1.0.0 (`LICENSE`, `COMMERCIAL-LICENCE.md`).
Optional outbound integrations (Anthropic, Google, Square, Hugging Face, ntfy)
are governed by each provider's terms; the README lists them. Security
disclosures: `SECURITY.md`. Changes: `CHANGELOG.md` (add to "Unreleased").

## Stack
Node app per the standard: Vue 3 (`<script setup>` only) + Vite + Tailwind 3
(CSS-variable tokens) + Pinia, Express 5 + better-sqlite3 + Drizzle schema,
Vitest, ESLint flat config + Prettier. sqlite-vec (JS cosine fallback) and
transformers.js local embeddings for the knowledge base; Claude API
(`@anthropic-ai/sdk`) for drafting only. Docker, port 3778. Version lives in
`version.js` (keep `package.json` in step).

## Commands
```bash
npm run dev        # Express (:3778) + Vite (:5173, proxies /api)
npm run build      # build frontend to dist/ (Express serves it in prod)
npm start          # production server
npm run migrate    # apply idempotent SQL migrations
npm run seed       # admin user + default settings + starter billing codes
npm run restore    # interactive restore from a backup snapshot (stop server first)
npm run reset-password  # offline CLI to reset a forgotten login password
npm test           # Vitest unit + route integration tests
npm run lint       # ESLint (enforces no-semi / single-quote / 2-space style)
npm run format     # Prettier (not yet enforced in CI, see docs/10-decisions.md)
```
Default login: `DEFAULT_USERNAME`/`DEFAULT_PASSWORD` env (admin/changeme).
API docs at `/api/docs`, health at `/healthz`. Before pushing, `npm run lint`
and `npm test` must pass; CI runs the same through `.github/workflows/checks.yml`.

## Hard rules
- Never hard-delete regulated records (clients, agreements, shifts, reports,
  billing) — `deleted_at` soft delete only. Billing codes deactivate, not delete.
- Never send whole PDFs or full participant records to the Claude API.
- AI output is always a draft; finalisation is an explicit human action
  (`finalised`/`signed_by_client`/`status=final`) enforced in services.
- Production refuses to start without real `SESSION_SECRET`/`ENCRYPTION_SECRET`.
- `ENCRYPTION_SECRET` cannot be rotated casually — existing ciphertext becomes
  unreadable. Document/backup it. A startup **encryption canary** (sealed in
  `settings.enc_canary`) refuses to boot if the secret no longer matches.
- Incident-flagged shift notes cannot be deleted.
- `/auth/login` is brute-force throttled (per ip+username) and supports optional
  TOTP 2FA; the TOTP secret + recovery-code hashes are encrypted at rest like
  any other PII (in `twoFactorService`, never in routes). Sign-in is the
  Fenici standard: a passkey first, then username and password; an account with
  TOTP gets a second step for the 6-digit code or a recovery code. A wrong
  username and a wrong password get the same message. The throttle
  and the per-route rate limiters are **DB-backed** (`throttle_hits` table, via
  `loginThrottle.js` / `rateLimit.js`) so lockouts survive restarts and hold
  across workers; expired buckets are purged hourly + lazily.
- Operator security policy (`securityPolicyService`): the admin can require a
  second factor (TOTP **or** a passkey) on every login (`require_2fa` setting,
  guarded `GET/PUT /auth/security-policy`). Enforcement is lockout-safe — a
  password login for an account without a second factor still succeeds but is
  flagged `must_enrol_2fa`, and the SPA router funnels it to Settings to enrol.
  Enabling the policy is blocked unless the acting admin already has a factor.
- Active sessions / trusted devices (`sessionService`): each login stamps device
  metadata (created/last-seen, IP, truncated UA) on the session; the operator
  lists their sessions and revokes any remotely (`GET /auth/sessions`,
  `DELETE /auth/sessions/:sid`, `POST /auth/sessions/revoke-others`). Ownership
  is verified before a session id can be revoked.
- Observability: structured logging (`logger.js`) with an access log recording
  method/route/status/duration only (never query strings or bodies). `LOG_FORMAT`
  picks the renderer: `pretty` (readable, aligned single lines — the request log
  gets a dedicated `<time> <LEVEL> <METHOD> <status> <path> <ms>` layout; the
  docker-compose default) or `json` (one object per line for shippers; the prod
  default when unset). Optional Prometheus scrape at `GET /metrics`
  (`METRICS_ENABLED`/`METRICS_TOKEN`) exposing HTTP counters/latency + app
  gauges; mounted before the auth stack like `/healthz`. When `METRICS_TOKEN` is
  set it is required (Bearer or `?token=`, constant-time compared); with no token
  set, token-less scrapes are served only to a private/loopback source address
  (a public source without a token gets 401). See `docs/metrics-setup.md`.
- Passkeys (WebAuthn) are a passwordless login factor (`passkeyService.js`,
  `@simplewebauthn`). Each authenticator is a `webauthn_credentials` row; public
  keys are non-secret (not encrypted) and the in-flight challenge lives on the
  session. Passkey *login* endpoints (`/auth/passkeys/login/*`) are CSRF-exempt
  (the WebAuthn challenge is the anti-forgery guard); registration/management
  sits behind the normal auth+CSRF gate. RP id/origin auto-derive from the
  request unless pinned via `WEBAUTHN_RP_ID`/`WEBAUTHN_ORIGIN`.
- Passwords are argon2id-hashed (19 MiB, 2 passes, 1 lane; `packages/core/src/utils/passwords.js`,
  pure JS so core still runs on both hosts). A bcrypt hash from before still
  verifies and is rehashed at that sign-in (staff and portal). Logged-in users
  change theirs in Settings (current password required); a forgotten password is
  reset offline via `npm run reset-password` — never over the API.
- Backups can be restored only via the offline `npm run restore` CLI (never over
  the API); a stale-backup warning logs on startup.
- Edge cases (STANDARDS.md 10, decisions D10 to D16): "today" and shown times
  use `settings.timeZone()` / `src/utils/time.js` (Settings zone, else `TZ`,
  else Australia/Perth), never `toISOString().slice(0, 10)` or the browser's
  zone. Edits send the loaded `updated_at` (`api.put(url, body, { version })`)
  and routes call `assertFresh` before updating. Text fields are trimmed and
  capped in the validators; passwords are never trimmed.

## Style
ES modules, no semicolons, single quotes, 2-space indent. Vue Composition API
with `<script setup>` exclusively. Tailwind only. The look follows Fiscus's
Material style: every colour is an RGB-triplet CSS variable in
`src/assets/main.css` (light by default, dark via `prefers-color-scheme`),
mapped to Tailwind names in `tailwind.config.js` (`fg` = text, `mid` = muted,
`surface` = cards, `ground` = page, `primary`, `indicator`, `tonal`, `danger`
etc.). Never hard-code a colour or use `white`/`black` for text. Shared pieces
live in `main.css`: `.card`, `.btn-*` pills, `.input`, `.tabs`/`.tab`,
`.is-selected`, `.fab` (floating on a phone), and `.scrim` + `.sheet` (bottom
sheet on a phone, dialog on desktop). The Geist font is self-hosted in
`public/fonts` (no third-party font requests; the CSP allows `'self'` only). Axios via `src/composables/useApi.js` (adds CSRF header,
unwraps envelope). JSDoc on all service functions and route handlers.
Dates ISO 8601, money as numbers (2dp), booleans 0/1.
