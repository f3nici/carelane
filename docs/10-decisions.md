# 10. Decisions

CareLane had no decisions file before 15 Dec 2026; earlier choices are
described in [02-architecture.md](02-architecture.md) and the CHANGELOG.

## 1. Locked

| # | Decision | Notes |
| --- | --- | --- |
| D1 | Adopt the Fenici build standard ([STANDARDS.md](../STANDARDS.md)) | 15 Dec 2026. Where this file and STANDARDS.md disagree, STANDARDS.md wins for the areas it covers. |
| D2 | Images on GitHub's registry, `ghcr.io/f3nici/carelane`, with Docker Hub (`f3nici/carelane`) as a mirror | The mirror is pushed only when `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN` are set, so the old image name keeps updating. Both linux/amd64 and linux/arm64. |
| D3 | Beta then release | Every green main build pushes `:beta` and `:beta-<short sha>`. A merged version bump (version.js and CHANGELOG) is tagged by Auto release, which starts Release to push `:<version>` and move `:latest`. Tags stay bare (`1.3.0`). |
| D4 | Trivy scans every built image; CI fails only on a fixable critical | |
| D5 | Actions pinned to full commit SHAs, base image pinned by digest | Dependabot proposes updates weekly, grouped. |
| D6 | The required status check stays named `check` | It is now a small job that passes when the shared checks and the image job pass, so the branch rule on main needs no change. |
| D7 | Licence changed from MIT with the Commons Clause to PolyForm Noncommercial 1.0.0, copyright Fenici | Commercial use, including running a for-profit practice on it, now needs a written licence (`COMMERCIAL-LICENCE.md`). |
| D8 | Prettier joins ESLint, matching the existing style (no semicolons, single quotes, no trailing commas) | The format check is not in CI yet: turning it on needs a one-off, mechanical reformat in its own pull request. |
| D9 | `strix.yml` (manual penetration test) stays | Outside the standard file set; manual trigger only. |
| D10 | Edge cases (STANDARDS.md 10), 28 Dec 2026 | See the rows below. |
| D11 | Stale edits are detected by `updated_at` sent as `If-Match` | The browser sends the `updated_at` it loaded; the route compares it with the row before updating and returns 409 `STALE_EDIT` ("This changed on another device, reload to see it"). A request without the header is not checked, so API clients and the mobile app keep working. Applies to shift notes, roster shifts, series, participants, agreements, reports, incidents and templates. No new column was needed. |
| D12 | One time zone for the app: Settings value, else `TZ`, else Australia/Perth | The existing Settings timezone (shared with the calendar mirror) wins; `TZ` replaces the hard-coded Perth default. Shift and due dates stay plain calendar days; instants stay UTC. The browser gets the zone from `/auth/me` and never uses its own. Tests run with `TZ=UTC` because older tests build dates in UTC; the time zone tests set Perth themselves. |
| D13 | Save-once by `Idempotency-Key` on POST | Used by the shift note form and the offline queue. The server keeps the first successful reply, encrypted, for 24 hours per login and replays it; a failed save frees the key. |
| D14 | Double submits are stopped in the browser | `useApi` joins an identical write still running, and while any write runs `<html data-saving>` holds the main buttons (CSS). Forms that had a busy flag keep it. |
| D15 | Usernames unique without regard to case | `COLLATE NOCASE` unique index on `users.username` and `client_portal_accounts.username`. The migration never renames or deletes: if old rows already differ only by case it skips the index and logs a warning, and sign-in prefers the exact-case match. |
| D16 | No unique NDIS number | Not added: existing tests create the same participant twice, and a duplicate check would change their behaviour. Double clicks are covered by D14. |
