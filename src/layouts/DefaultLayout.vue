<script setup>
import { ref } from 'vue'
import AppSidebar from '../components/AppSidebar.vue'
import QuickSwitcher from '../components/QuickSwitcher.vue'

const switcher = ref(null)
</script>

<template>
  <div class="min-h-screen md:flex">
    <AppSidebar @open-search="switcher?.show()" />
    <main class="app-main flex-1 min-w-0 max-w-[1400px] px-4 pt-3 md:pl-6 md:pr-8 md:pt-8 md:pb-14">
      <router-view />
    </main>
    <QuickSwitcher ref="switcher" />
  </div>
</template>

<style scoped>
/* Room under the page for the phone's navigation bar (and a floating action). */
.app-main { padding-bottom: calc(var(--nav-h) + 24px + env(safe-area-inset-bottom)); }
.app-main:has(.fab) { padding-bottom: calc(var(--nav-h) + 96px + env(safe-area-inset-bottom)); }
@media (min-width: 768px) {
  .app-main, .app-main:has(.fab) { padding-bottom: 56px; }
}
</style>
