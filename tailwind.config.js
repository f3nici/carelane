/**
 * Every colour is a CSS variable from src/assets/main.css, so one palette
 * serves light and dark (Auto, Light or Dark in Settings) and Tailwind's `/opacity`
 * modifiers still work. The tokens follow Fiscus's Material look: a tonal
 * ground, white cards, a violet primary (#6750a4), quiet greys.
 *
 * `fg` is the text colour on the ground and on cards; `mid` is muted text.
 * @type {import('tailwindcss').Config}
 */
const token = name => `rgb(var(--c-${name}) / <alpha-value>)`

export default {
  content: ['./index.html', './src/**/*.{vue,js}'],
  theme: {
    extend: {
      colors: {
        primary: token('primary'),
        'on-primary': token('on-primary'),
        accent: token('accent'),
        deep: token('ground'),
        ground: token('ground'),
        surface: token('surface'),
        raised: token('raised'),
        fg: token('fg'),
        mid: token('muted'),
        outline: token('outline'),
        indicator: token('indicator'),
        'on-indicator': token('on-indicator'),
        tonal: token('tonal'),
        inverse: token('inverse'),
        'on-inverse': token('on-inverse'),
        scrim: 'rgb(var(--c-scrim) / var(--scrim-alpha))',
        success: token('success'),
        warning: token('warning'),
        danger: token('danger'),
        info: token('info')
      },
      fontFamily: {
        sans: ['Geist', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        heading: ['Geist', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace']
      },
      borderRadius: {
        card: '20px',
        inner: '12px',
        control: '10px',
        chip: '8px'
      },
      boxShadow: {
        float: '0 8px 28px rgba(16, 24, 40, 0.16), 0 2px 6px rgba(16, 24, 40, 0.08)'
      }
    }
  },
  plugins: []
}
