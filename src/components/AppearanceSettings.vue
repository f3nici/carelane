<script setup>
import { useApi } from '../composables/useApi.js'
import { useTheme } from '../composables/useTheme.js'
import { useAuthStore } from '../stores/auth.js'

const api = useApi()
const auth = useAuthStore()
const { theme, applyTheme } = useTheme()

const OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }
]

/** Apply at once, then save to the account so every device follows it. */
async function choose (value) {
  if (value === theme.value) return
  const before = theme.value
  applyTheme(value)
  try {
    await api.put('/auth/preferences', { theme: value })
    if (auth.user) auth.user.theme = value
  } catch {
    // Offline or refused: keep this device's choice, the toast says why.
    if (auth.offlineSession) return
    applyTheme(before)
  }
}
</script>

<template>
  <div class="card space-y-3">
    <h3 class="font-semibold">Appearance</h3>
    <p class="text-xs text-mid">Auto follows your device. Light or Dark stays as chosen on every device you sign in on.</p>
    <div class="segmented" role="radiogroup" aria-label="Theme">
      <button
        v-for="o in OPTIONS"
        :key="o.value"
        type="button"
        role="radio"
        :aria-checked="theme === o.value ? 'true' : 'false'"
        :data-theme-option="o.value"
        @click="choose(o.value)"
      >{{ o.label }}</button>
    </div>
  </div>
</template>
