<script setup>
import { useToastStore } from '../stores/toast.js'

// Messages are a dark snackbar at the foot of the screen (above the phone's
// navigation bar); an error or warning carries a coloured mark.
const store = useToastStore()
const marks = {
  success: 'bg-success',
  error: 'bg-danger',
  warning: 'bg-warning'
}
</script>

<template>
  <div class="toast-stack fixed inset-x-4 z-[60] flex flex-col items-center gap-2 pointer-events-none md:left-auto md:right-6 md:items-end" aria-live="polite">
    <transition-group name="toast">
      <div
        v-for="toast in store.toasts"
        :key="toast.id"
        role="status"
        class="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-xl bg-inverse px-4 py-3.5 text-sm text-on-inverse shadow-float cursor-pointer md:w-auto md:min-w-[320px]"
        @click="store.dismiss(toast.id)"
      >
        <span v-if="marks[toast.type]" class="mt-1.5 h-2 w-2 shrink-0 rounded-full" :class="marks[toast.type]" aria-hidden="true"></span>
        <span class="flex-1">{{ toast.message }}</span>
      </div>
    </transition-group>
  </div>
</template>

<style scoped>
.toast-stack { bottom: calc(var(--nav-h) + 16px + env(safe-area-inset-bottom)); }
@media (min-width: 768px) { .toast-stack { bottom: 24px; } }
.toast-enter-active, .toast-leave-active { transition: all 0.25s ease }
.toast-enter-from, .toast-leave-to { opacity: 0; transform: translateY(8px) }
</style>
