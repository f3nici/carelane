// Applies the saved Light or Dark choice before the first paint, so there is
// no flash. Auto (or nothing saved) leaves <html> alone and the CSS follows
// the device. Loaded as a file, not inline, so the CSP stays 'self' only.
// The app keeps this key in step with the signed-in user's setting
// (src/composables/useTheme.js).
;(function () {
  var DARK = '#111214'
  var LIGHT = '#f3f5f7'
  var theme
  try { theme = localStorage.getItem('carelane:theme') } catch (e) { theme = null }
  if (theme !== 'light' && theme !== 'dark') return
  var root = document.documentElement
  root.setAttribute('data-theme', theme)
  var metas = document.querySelectorAll('meta[name="theme-color"]')
  for (var i = 0; i < metas.length; i++) {
    metas[i].removeAttribute('media')
    metas[i].setAttribute('content', theme === 'dark' ? DARK : LIGHT)
  }
})()
