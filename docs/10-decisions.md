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
