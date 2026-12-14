<script setup>
import { ref, onMounted } from 'vue'
import { RouterView, RouterLink, useRouter } from 'vue-router'
import axios from 'axios'
import { usePortalAuthStore } from '../stores/portalAuth.js'

/**
 * Minimal, branded shell for the participant-facing client portal. Deliberately
 * unrelated to the staff DefaultLayout/sidebar — a participant sees only the
 * business name, their own name, two sections (Shift notes / Documents) and a
 * sign-out button.
 */
const portal = usePortalAuthStore()
const router = useRouter()
const businessName = ref('CareLane')

onMounted(async () => {
  try {
    const res = await axios.get('/api/v1/portal/auth/config', { withCredentials: true })
    if (res.data.data?.business_name) businessName.value = res.data.data.business_name
  } catch { /* keep the default */ }
})

async function signOut () {
  await portal.logout()
  router.push({ name: 'portal-login' })
}
</script>

<template>
  <div class="min-h-screen flex flex-col">
    <header class="sticky top-0 z-20 bg-ground" style="padding-top: env(safe-area-inset-top)">
      <div class="max-w-3xl mx-auto px-4 pt-3 pb-1 flex items-center justify-between gap-4">
        <div class="min-w-0">
          <p class="text-lg font-semibold tracking-tight truncate">{{ businessName }}</p>
          <p class="text-xs text-mid">Participant portal</p>
        </div>
        <div class="flex items-center gap-3 shrink-0">
          <span v-if="portal.label" class="text-sm text-mid hidden sm:inline">{{ portal.label }}</span>
          <button class="btn-ghost text-xs" @click="signOut">Sign out</button>
        </div>
      </div>
      <nav class="tabs max-w-3xl mx-auto px-4">
        <RouterLink :to="{ name: 'portal-notes' }" class="tab">Shift notes</RouterLink>
        <RouterLink :to="{ name: 'portal-documents' }" class="tab">Documents</RouterLink>
      </nav>
    </header>

    <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-6">
      <RouterView />
    </main>

    <footer class="py-6 px-4 text-center text-xs text-mid">
      Your information is private and read-only. Contact your provider if anything looks incorrect.
    </footer>
  </div>
</template>
