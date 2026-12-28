# Changelog

Each release has a version tag you can pull, and its notes on the GitHub
release page. From 1.3.0 the notes are also written here, so they can be pasted
into the release:

- **All releases:** <https://github.com/f3nici/carelane/releases>
- **Latest:** <https://github.com/f3nici/carelane/releases/latest>

Pull a specific version by its tag — e.g.:

```bash
git checkout 1.0.0                      # from source
docker pull f3nici/carelane:1.0.0       # older releases are on Docker Hub
```

Versioning follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html);
tags are the bare version number (e.g. `1.0.0`, no `v` prefix).

Releases publish themselves: bump `version.js` (and `package.json`), add the
version's `## x.y.z` section here, and merge to `main`. Once CI is green, the
Auto release workflow tags the commit, publishes the GitHub release with this
section as its notes, and starts the Release workflow, which tests and pushes
the image as `ghcr.io/f3nici/carelane:<version>` (mirrored to Docker Hub as
`f3nici/carelane`) and moves `latest` to it. A pre-release pushes its version
only. Every green build of `main` is also published as `:beta` and
`:beta-<short sha>`. Publishing a release by hand on GitHub
still works, and Auto release then leaves it alone.

## Unreleased

## 1.4.1

Checked against the edge cases in STANDARDS.md section 10.

### Security

- Resetting a password with `npm run reset-password` now signs that login out
  everywhere, so a lost or stolen device does not stay signed in.
- Every text field has a length cap on the server, and a password is capped at
  1,000 characters before it reaches the hasher, so one request cannot fill the
  disk or tie up the server.
- Usernames are unique in any case ("Sam" and "sam" are one login), enforced by
  a database index, so a second account cannot be made under the same name.

### Fixed

- Shift dates, "today" and times shown in the app follow the app's time zone
  (`TZ`, default Australia/Perth, or the zone in Settings) instead of UTC or
  the browser's clock. Before, a note started before 8 am in Perth defaulted to
  yesterday, and clicking a day on the roster could pick the day before.
- The dashboard, upcoming shifts, document expiry, goals, repeating shifts,
  the calendar feed and Square due dates all count days in that zone.
- The nightly backup runs at `BACKUP_TIME` in that zone, not the container's.
- An edit saved from a stale page (a shift, roster entry, series, participant,
  agreement, report, incident or template changed on another device since it
  was opened) is refused with "This changed on another device, reload to see
  it" instead of silently undoing the other change.
- A double click or a held Enter key saves once: identical saves still running
  are joined, and the main buttons wait while a save runs.
- A shift note saved offline, or retried after a dropped connection, is stored
  once: each note carries a save key the server remembers for a day.
- Text is trimmed before it is checked, so a name of only spaces is refused and
  a blank optional note is stored as empty. Spaces inside a password are kept,
  and a password of only spaces is refused.
- Form errors read in plain words ("First name can't be empty") instead of
  "Request validation failed".
- Long words in names and notes wrap instead of widening the page, and
  right-to-left text (Arabic, Hebrew) in fields and names shows in the right
  order.

### Other

- README: screenshots of the current look (light and dark, desktop and phone,
  and the sign-in page), and the sign-in and look under Features.
- `TZ` added to `.env.example`, `docker-compose.yml` and the README.

## 1.4.0

### Security

- Passwords are hashed with argon2id (19 MiB memory, 2 passes, 1 lane, as
  OWASP suggests) in place of bcrypt, for staff and portal logins. A bcrypt
  password still signs in and is rehashed at that sign-in, so nobody resets
  anything.

### Look and sign-in

- The Fenici look with a violet accent (`#6750a4`), and an Auto / Light / Dark
  setting under Settings, Appearance. Auto follows the device. The choice is
  saved to your account and applied before the page paints, so the sign-in
  page matches too.
- Sign-in offers a passkey first, then username and password. An account with
  an authenticator app is asked for its code on a second step, with a link to
  use a recovery code instead. A wrong username and a wrong password now get
  the same message.

### Dependencies

- helmet 9, the Anthropic SDK 1.20 (API version 2026-10-21; CareLane sends
  none of the fields it removes) and @stylistic/eslint-plugin 6.

### Build and licence

- Follows the Fenici build standard ([STANDARDS.md](STANDARDS.md)).
- Images are published to GitHub's registry, `ghcr.io/f3nici/carelane`, for
  amd64 and arm64. Docker Hub (`f3nici/carelane`) stays as a mirror with the
  same tags, so existing installs keep updating. `docker-compose.yml` now pulls
  from GitHub's registry.
- Every image is scanned with Trivy before it is published.
- Licence changed to PolyForm Noncommercial 1.0.0. Commercial use now needs a
  written licence from Fenici (see `COMMERCIAL-LICENCE.md`).

## 1.3.0

### A new look

- CareLane now uses the same Material style as Fiscus: a light tonal page,
  white rounded cards, pill buttons, outlined fields and the Geist font.
- Light or dark follows the device setting (it was always dark before).
- On a phone: a bottom navigation bar (Home, Clients, Roster, Notes), a menu
  drawer for everything else, forms that open as bottom sheets, and a floating
  button for the main action on list pages.
- On a computer: a sidebar with a search pill, dialogs in the middle of the
  screen and a snackbar for messages.
- The font is served by CareLane itself; the app no longer loads anything from
  Google Fonts, and the content security policy allows only CareLane's own
  fonts and styles.
- Small fixes found on the way: long lines no longer widen the dashboard and
  the agreements and documents lists on a phone, the 2FA QR code keeps a white
  background, and opening the sign-in page no longer shows a "not
  authenticated" message.

### Security

- All 27 npm advisories fixed (4 critical), including vite, zod, multer, sharp,
  dompurify and the express dependency tree. `npm audit` reports none.
- ntfy notifications: closed a server-side request forgery bypass through
  IPv4-mapped and NAT64 IPv6 addresses and redirects.
- The audit log no longer stores the decrypted text of incident, restrictive
  practice and medication changes.
- Incident and export PDFs are deleted once downloaded.
- Share links: the view limit can no longer be exceeded by opening a link many
  times at once, and links stop working once the participant is deleted.
- Support workers can no longer create a shift note already marked billed, and
  no longer see service agreement counts on their dashboard.
- Changing a participant's portal password signs out their portal sessions.
- In demo mode, revoking sessions is locked like the other account settings.

### Fixes

- Editing one scheduled shift keeps its assigned support worker.
- Overnight shifts end on the next day in the calendar feed and Google
  Calendar.
- An invalid timezone in the Google Calendar settings is refused.

### Under the hood

- The Docker image now runs on Node 24 (the current long-term support
  release) instead of Node 22. CI tests on Node 24 too.
- pdfkit updated to 0.21.

### Releases

- Publishing a GitHub release now builds, tests and pushes the Docker image
  automatically. CI also builds and smoke tests the image on every pull
  request.

### Upgrading

No changes to `docker-compose.yml` or `.env`. Pull the new image and restart
(in Dockge: Update). If you pin a version, change the tag to `1.3.0`.
