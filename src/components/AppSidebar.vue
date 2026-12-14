<script setup>
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useApi } from '../composables/useApi.js'
import { useAuthStore } from '../stores/auth.js'
import BrandLogo from './BrandLogo.vue'
import { VERSION } from '../../version.js'

const emit = defineEmits(['open-search'])

const api = useApi()
const auth = useAuthStore()
const router = useRouter()
const route = useRoute()
const stats = ref({})
const mobileOpen = ref(false)

function openSearch () {
  mobileOpen.value = false
  emit('open-search')
}

// `admin: true` items are hidden from support-worker logins (they are operator
// tools the server also refuses for a worker).
const nav = [
  { name: 'dashboard', to: '/', label: 'Dashboard', short: 'Home', icon: 'M3 12l9-9 9 9M5 10v10h5v-6h4v6h5V10', count: null },
  { name: 'clients', to: '/clients', label: 'Clients', icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z', count: 'active_clients' },
  { name: 'roster', to: '/roster', label: 'Roster', icon: 'M8 7V3m8 4V3m-9 8h18M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z', count: 'upcoming_shifts' },
  { name: 'shifts', to: '/shifts', label: 'Notes', short: 'Notes', icon: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z', count: 'unfinalised_notes' },
  { name: 'documents', to: '/documents', label: 'Documents', icon: 'M9 12h6m-6 4h6M7 3h7l5 5v13H7a2 2 0 01-2-2V5a2 2 0 012-2z', count: null, admin: true },
  { name: 'knowledge', to: '/knowledge', label: 'Knowledge Base', icon: 'M12 6.25c-2.4-1.5-5.4-1.5-8 0v12c2.6-1.5 5.6-1.5 8 0 2.4-1.5 5.4-1.5 8 0v-12c-2.6-1.5-5.6-1.5-8 0zm0 0v12', count: 'documents_indexed' },
  { name: 'team', to: '/team', label: 'Team', icon: 'M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-4-4 4 4 0 004 4zm6 0a3 3 0 10-2.5-4.5', count: null, admin: true },
  { name: 'deleted', to: '/deleted', label: 'Deleted Items', icon: 'M19 7l-.87 12.14A2 2 0 0116.14 21H7.86a2 2 0 01-1.99-1.86L5 7m5 4v6m4-6v6M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3M4 7h16', count: null, admin: true },
  { name: 'settings', to: '/settings', label: 'Settings', icon: 'M10.3 4.3a1.7 1.7 0 013.4 0 1.7 1.7 0 002.6 1.1 1.7 1.7 0 012.4 2.4 1.7 1.7 0 001 2.5 1.7 1.7 0 010 3.4 1.7 1.7 0 00-1 2.6 1.7 1.7 0 01-2.4 2.4 1.7 1.7 0 00-2.6 1 1.7 1.7 0 01-3.4 0 1.7 1.7 0 00-2.5-1 1.7 1.7 0 01-2.4-2.4 1.7 1.7 0 00-1.1-2.6 1.7 1.7 0 010-3.4 1.7 1.7 0 001.1-2.5 1.7 1.7 0 012.4-2.4 1.7 1.7 0 002.5-1.1zM15 12a3 3 0 11-6 0 3 3 0 016 0z', count: null, admin: true }
]

// Support workers see only their own dashboard, clients, roster and notes.
const visibleNav = computed(() => nav.filter(item => auth.isAdmin || !item.admin))

// The bottom bar on a phone: the four screens used every shift. Everything
// else is in the menu that slides in from the right.
const tabNames = ['dashboard', 'clients', 'roster', 'shifts']
const tabs = computed(() => nav.filter(item => tabNames.includes(item.name)))

/** True when `item` is the screen being shown (the dashboard only on `/`). */
function isActive (item) {
  return item.to === '/' ? route.path === '/' : route.path === item.to || route.path.startsWith(item.to + '/')
}

// Close the mobile drawer whenever the route changes, and on Escape.
watch(() => route.fullPath, () => { mobileOpen.value = false })
function onKeydown (e) { if (e.key === 'Escape' && mobileOpen.value) mobileOpen.value = false }
onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))

onMounted(async () => {
  try {
    const res = await api.get('/dashboard/stats')
    stats.value = res.data
  } catch { /* counts are decorative */ }
})

async function logout () {
  mobileOpen.value = false
  await auth.logout()
  router.push({ name: 'login' })
}
</script>

<template>
  <!-- Phone: a small top app bar (the mark, then search and the menu). -->
  <header class="md:hidden sticky top-0 z-30 flex items-center justify-between gap-3 bg-ground px-4" style="min-height: var(--topbar-h); padding-top: env(safe-area-inset-top)">
    <router-link to="/" class="min-w-0" aria-label="CareLane home"><BrandLogo size="sm" :prompt="false" /></router-link>
    <div class="flex items-center -mr-2">
      <button class="icon-btn" aria-label="Search clients" @click="openSearch">
        <svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.3-4.3M11 18a7 7 0 110-14 7 7 0 010 14z" /></svg>
      </button>
      <button class="icon-btn" aria-label="Open menu" :aria-expanded="mobileOpen" @click="mobileOpen = true">
        <svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
      </button>
    </div>
  </header>

  <!-- Phone: the navigation bar, a tonal pill behind the current tab's icon. -->
  <nav class="md:hidden fixed inset-x-0 bottom-0 z-30 flex justify-around bg-[rgb(var(--c-nav))] px-1 pt-3 select-none" style="min-height: var(--nav-h); padding-bottom: calc(12px + env(safe-area-inset-bottom))" aria-label="Main">
    <router-link
      v-for="item in tabs"
      :key="item.name"
      :to="item.to"
      class="group flex-1 min-w-0 flex flex-col items-center gap-1 text-xs font-medium"
      :class="isActive(item) ? 'text-fg font-semibold' : 'text-mid'"
      :aria-current="isActive(item) ? 'page' : undefined"
    >
      <span class="relative inline-flex items-center justify-center rounded-full px-5 py-1 transition-colors" :class="isActive(item) ? 'bg-indicator text-on-indicator' : ''">
        <svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" :d="item.icon" /></svg>
        <span v-if="item.count && stats[item.count] && item.name === 'shifts'" class="absolute -top-0.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-danger text-[10px] leading-4 font-semibold text-surface text-center">{{ stats[item.count] }}</span>
      </span>
      <span class="max-w-full truncate">{{ item.short || item.label }}</span>
    </router-link>
  </nav>

  <!-- Phone: the menu, a panel from the right with every screen. -->
  <transition name="drawer-scrim">
    <div v-if="mobileOpen" class="md:hidden fixed inset-0 z-40 bg-scrim" @click="mobileOpen = false"></div>
  </transition>
  <transition name="drawer">
    <aside
      v-if="mobileOpen"
      class="md:hidden fixed inset-y-0 right-0 z-50 flex w-[min(320px,86vw)] flex-col bg-surface text-fg rounded-l-2xl shadow-float"
      style="padding-top: env(safe-area-inset-top); padding-bottom: env(safe-area-inset-bottom)"
      role="dialog"
      aria-modal="true"
      aria-label="Menu"
    >
      <div class="flex items-center justify-between pl-6 pr-3 py-2" style="min-height: var(--topbar-h)">
        <BrandLogo size="sm" :prompt="false" />
        <button class="icon-btn" aria-label="Close menu" @click="mobileOpen = false">
          <svg class="h-6 w-6" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <nav class="flex-1 overflow-y-auto overscroll-contain px-3 pb-3 flex flex-col">
        <router-link
          v-for="item in visibleNav"
          :key="item.name"
          :to="item.to"
          class="flex items-center gap-3 min-h-[56px] px-4 rounded-full text-[15px] font-medium transition-colors"
          :class="isActive(item) ? 'bg-indicator text-on-indicator font-semibold' : 'hover:bg-fg/5 active:bg-fg/10'"
        >
          <svg class="h-5 w-5 shrink-0" :class="isActive(item) ? '' : 'text-mid'" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" :d="item.icon" /></svg>
          <span class="flex-1 truncate">{{ item.label }}</span>
          <span v-if="item.count && stats[item.count]" class="text-sm text-mid tabular-nums">{{ stats[item.count] }}</span>
        </router-link>
        <button class="flex items-center gap-3 min-h-[56px] px-4 rounded-full text-[15px] font-medium text-left hover:bg-fg/5" @click="logout">
          <svg class="h-5 w-5 shrink-0 text-mid" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M15 17l5-5-5-5M20 12H9M12 21H5a2 2 0 01-2-2V5a2 2 0 012-2h7" /></svg>
          Sign out
        </button>
      </nav>
      <div class="flex items-baseline justify-between gap-3 px-7 py-4 border-t border-fg/10 text-sm">
        <div class="min-w-0">
          <p class="truncate font-medium">{{ auth.user?.display_name }}</p>
          <p class="text-xs text-mid">{{ auth.isAdmin ? 'Admin' : 'Support worker' }}</p>
        </div>
        <span class="text-xs text-mid tabular-nums">v{{ VERSION }}</span>
      </div>
    </aside>
  </transition>

  <!-- Wide screen: the sidebar. -->
  <aside class="hidden md:flex sticky top-0 h-screen w-64 shrink-0 flex-col gap-0.5 overflow-y-auto px-3 pt-5 pb-4">
    <router-link to="/" class="px-4 pt-1 pb-4" aria-label="CareLane home"><BrandLogo size="sm" /></router-link>
    <button
      class="mb-3 flex w-full items-center gap-3 min-h-[44px] rounded-full bg-surface px-4 text-sm text-mid transition-colors hover:text-fg hover:bg-fg/5"
      @click="openSearch"
    >
      <svg class="h-5 w-5 shrink-0" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M21 21l-4.3-4.3M11 18a7 7 0 110-14 7 7 0 010 14z" /></svg>
      <span class="flex-1 text-left">Search clients</span>
      <kbd class="font-sans text-xs text-mid">⌘K</kbd>
    </button>
    <nav class="flex flex-1 flex-col gap-0.5" aria-label="Main">
      <router-link
        v-for="item in visibleNav"
        :key="item.name"
        :to="item.to"
        class="flex items-center gap-3 min-h-[44px] rounded-full px-4 text-sm font-medium transition-colors"
        :class="isActive(item) ? 'bg-indicator text-on-indicator font-semibold' : 'text-fg hover:bg-fg/5'"
        :aria-current="isActive(item) ? 'page' : undefined"
      >
        <svg class="h-5 w-5 shrink-0" :class="isActive(item) ? '' : 'text-mid'" fill="none" stroke="currentColor" stroke-width="1.6" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" :d="item.icon" /></svg>
        <span class="flex-1 truncate">{{ item.label }}</span>
        <span v-if="item.count && stats[item.count]" class="text-xs tabular-nums" :class="isActive(item) ? '' : 'text-mid'">{{ stats[item.count] }}</span>
      </router-link>
    </nav>
    <div class="mt-4 border-t border-fg/10 px-4 pt-4 text-sm">
      <p class="truncate font-medium">{{ auth.user?.display_name }}</p>
      <p class="text-xs text-mid">{{ auth.isAdmin ? 'Admin' : 'Support worker' }}</p>
      <div class="mt-2 flex items-center justify-between">
        <button class="-ml-3 btn-text text-xs" @click="logout">Sign out</button>
        <span class="text-xs text-mid tabular-nums">v{{ VERSION }}</span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.drawer-enter-active { transition: transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1); }
.drawer-leave-active { transition: transform 0.24s cubic-bezier(0.4, 0, 1, 1); }
.drawer-enter-from, .drawer-leave-to { transform: translateX(100%); }
.drawer-scrim-enter-active, .drawer-scrim-leave-active { transition: opacity 0.24s; }
.drawer-scrim-enter-from, .drawer-scrim-leave-to { opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .drawer-enter-active, .drawer-leave-active, .drawer-scrim-enter-active, .drawer-scrim-leave-active { transition: none; }
}
</style>
