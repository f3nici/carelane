<script setup>
defineProps({
  open: { type: Boolean, default: false },
  title: { type: String, default: 'Are you sure?' },
  message: { type: String, default: '' },
  confirmLabel: { type: String, default: 'Confirm' },
  danger: { type: Boolean, default: false }
})

const emit = defineEmits(['confirm', 'cancel'])
</script>

<template>
  <teleport to="body">
    <div v-if="open" class="scrim" @click.self="emit('cancel')">
      <div class="sheet md:max-w-sm" role="alertdialog" aria-modal="true" :aria-label="title">
        <h3 class="text-lg font-semibold mb-2">{{ title }}</h3>
        <p class="text-sm text-mid mb-5">{{ message }}</p>
        <div class="flex justify-end gap-2">
          <button class="btn-ghost" @click="emit('cancel')">Cancel</button>
          <button :class="danger ? 'btn-danger' : 'btn-primary'" @click="emit('confirm')">{{ confirmLabel }}</button>
        </div>
      </div>
    </div>
  </teleport>
</template>
