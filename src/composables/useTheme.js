import { ref } from 'vue'

/**
 * Auto / Light / Dark (Fenici standard, section 3).
 *
 * The signed-in user's choice is stored on the server (PUT /auth/preferences)
 * and mirrored to localStorage, which /theme.js reads before the first paint so
 * the sign-in page and a reload match. Light or Dark sets `data-theme` on
 * <html>; Auto removes it and the CSS follows the device.
 */
export const THEMES = ['auto', 'light', 'dark']
export const THEME_KEY = 'carelane:theme'

// theme-color for the browser chrome, matching --c-ground in main.css.
const CHROME = { light: '#f3f5f7', dark: '#111214' }

const current = ref(readStored())

/** The choice saved on this device, or 'auto'. */
export function readStored () {
  try {
    const value = localStorage.getItem(THEME_KEY)
    return THEMES.includes(value) ? value : 'auto'
  } catch {
    return 'auto'
  }
}

/**
 * Apply a choice to the page and remember it on this device.
 * @param {string} theme auto | light | dark (anything else is treated as auto)
 */
export function applyTheme (theme) {
  const value = THEMES.includes(theme) ? theme : 'auto'
  current.value = value
  try {
    if (value === 'auto') localStorage.removeItem(THEME_KEY)
    else localStorage.setItem(THEME_KEY, value)
  } catch { /* storage may be unavailable (private mode) */ }
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (value === 'auto') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', value)
  const metas = document.querySelectorAll('meta[name="theme-color"]')
  metas.forEach((meta, i) => {
    if (value === 'auto') {
      // Back to one tag per scheme, as index.html has them.
      const scheme = i === 0 ? 'light' : 'dark'
      meta.setAttribute('media', `(prefers-color-scheme: ${scheme})`)
      meta.setAttribute('content', CHROME[scheme])
    } else {
      meta.removeAttribute('media')
      meta.setAttribute('content', CHROME[value])
    }
  })
}

/** The current choice, reactive, for the Settings control. */
export function useTheme () {
  return { theme: current, THEMES, applyTheme }
}
