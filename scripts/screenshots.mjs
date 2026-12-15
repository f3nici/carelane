// Screenshots for review: the sign-in page and a few screens of the demo, in
// light and dark, desktop and phone. Run by .github/workflows/screenshots.yml
// against a demo server on the runner (made-up participants only):
//
//     node scripts/screenshots.mjs http://localhost:3778 screenshots
//
// Needs the playwright package and Chromium, which the workflow installs.
// The theme is left on Auto and the device's scheme is emulated, so the
// signed-in user's own setting cannot override it. Fails if a page logs an
// error.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const BASE = (process.argv[2] || 'http://localhost:3778').replace(/\/$/, '')
const OUT = process.argv[3] || 'screenshots'
const SCREENS = { dashboard: '/', roster: '/roster', clients: '/clients', settings: '/settings' }
const VIEWPORTS = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
}

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
const errors = []
for (const theme of ['light', 'dark']) {
  for (const device of Object.keys(VIEWPORTS)) {
    const context = await browser.newContext({ ...VIEWPORTS[device], colorScheme: theme, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.on('pageerror', e => errors.push(`${theme}/${device}: ${e.message}`))
    // The sign-in page asks /auth/me first and gets a 401 until someone signs
    // in; the browser logs that as an error, but it is the expected answer.
    page.on('console', m => {
      if (m.type() !== 'error' || /status of 401/.test(m.text())) return
      errors.push(`${theme}/${device}: ${m.text()}`)
    })

    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' })
    await page.screenshot({ path: join(OUT, `login-${theme}-${device}.png`) })
    // The demo fills in its own login.
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL(url => !url.pathname.startsWith('/login'))

    for (const [name, path] of Object.entries(SCREENS)) {
      await page.goto(BASE + path, { waitUntil: 'networkidle' })
      await page.screenshot({ path: join(OUT, `${name}-${theme}-${device}.png`) })
    }
    await context.close()
  }
}
await browser.close()
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log('screenshots written to', OUT)
