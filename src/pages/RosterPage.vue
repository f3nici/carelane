<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import VueCal from 'vue-cal'
import 'vue-cal/dist/vuecal.css'
import { useApi } from '../composables/useApi.js'
import { useAuthStore } from '../stores/auth.js'
import ScheduledShiftModal from '../components/ScheduledShiftModal.vue'
import RecurringSeriesModal from '../components/RecurringSeriesModal.vue'
import RecurringSeriesPanel from '../components/RecurringSeriesPanel.vue'
import StatusBadge from '../components/StatusBadge.vue'
import CalendarFeedSettings from '../components/CalendarFeedSettings.vue'
import { calendarDay, formatTime, today } from '../utils/time.js'

const api = useApi()
const router = useRouter()
const auth = useAuthStore()

const events = ref([])
const clients = ref([])
const workers = ref([])
const upcoming = ref([])
const active = ref(null)
const range = ref({ from: '', to: '' })

const modalOpen = ref(false)
const selectedShift = ref(null)
const selectedDate = ref('')
// Set when the admin steps up from a single occurrence to the series behind it.
const editingSeries = ref(null)
const seriesRefreshKey = ref(0)

const STATUS_BADGE = { scheduled: 'draft', in_progress: 'active', completed: 'finalised', cancelled: 'unbilled' }

onMounted(async () => {
  const c = await api.get('/clients', { active: 'true', per_page: 100 })
  clients.value = c.data
  // Admins can roster shifts to any active support worker.
  if (auth.isAdmin) {
    try {
      const u = await api.get('/users')
      workers.value = u.data.filter(x => x.role === 'worker' && x.active)
    } catch { /* non-fatal */ }
  }
  await loadUpcoming()
})

/** vue-cal emits the visible window (on init via `ready`, and on every change). */
async function onViewChange (e) {
  // In month view the grid spills into adjacent months — load that full range.
  range.value = { from: fmt(e.firstCellDate || e.startDate), to: fmt(e.lastCellDate || e.endDate) }
  await loadEvents()
}

// vue-cal cells are local-midnight Dates: read their own calendar day.
const fmt = d => calendarDay(d)

async function loadEvents () {
  if (!range.value.from) return
  const res = await api.get('/schedule', range.value)
  events.value = res.data.filter(s => s.status !== 'cancelled').map(toEvent)
}

async function loadUpcoming () {
  const res = await api.get('/schedule/upcoming', { days: 14 })
  upcoming.value = res.data.upcoming
  active.value = res.data.active
}

function toEvent (s) {
  const start = `${s.scheduled_date} ${s.start_time || '09:00'}`
  const end = `${s.scheduled_date} ${s.end_time || s.start_time || '10:00'}`
  return {
    start,
    end,
    // A leading 🔁 marks an occurrence of a repeating appointment, so it is
    // obvious from the calendar that editing it changes one day of many.
    title: (s.recurrence_id ? '🔁 ' : '') + s.client_display_name + (s.title ? ` · ${s.title}` : ''),
    class: `ev-${s.status}`,
    raw: s
  }
}

function openNew (date) {
  // Only an admin rosters shifts; a worker can view and clock in/out only.
  if (!auth.isAdmin) return
  selectedShift.value = null
  selectedDate.value = date ? fmt(date) : today()
  modalOpen.value = true
}

function openExisting (shift) {
  selectedShift.value = shift
  modalOpen.value = true
}

async function refresh () {
  await Promise.all([loadEvents(), loadUpcoming()])
}

/**
 * Step up from one occurrence to its whole series. Closes the per-shift modal
 * so the two never stack, and carries the occurrence's date across to prefill
 * "stop repeating from this one onward".
 * @param {{id:number, from:string}} e
 */
function openSeries (e) {
  modalOpen.value = false
  editingSeries.value = e
}

/** A series edit rewrites upcoming occurrences — reload the calendar and list. */
async function onSeriesChanged () {
  seriesRefreshKey.value++
  await refresh()
}

function goWriteNote (scheduledId) {
  modalOpen.value = false
  router.push(`/shifts/new?from_schedule=${scheduledId}`)
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-2xl font-semibold">Roster</h1>
      <button v-if="auth.isAdmin" class="btn-primary fab" @click="openNew()">+ Schedule shift</button>
    </div>

    <!-- Currently clocked-in banner -->
    <div v-if="active" class="card border-accent/40 flex flex-wrap items-center justify-between gap-3">
      <div>
        <p class="text-sm font-medium">⏱ On shift — <bdi>{{ active.client_display_name }}</bdi></p>
        <p class="text-xs text-mid">Clocked in at {{ formatTime(active.clock_in_at) }}</p>
      </div>
      <button class="btn-primary" @click="openExisting(active)">Clock out &amp; write note</button>
    </div>

    <div class="grid lg:grid-cols-3 gap-5">
      <div class="card lg:col-span-2 !p-2">
        <vue-cal
          class="carelane-cal"
          style="height: 640px"
          :time-from="6 * 60"
          :time-to="22 * 60"
          :disable-views="['years']"
          active-view="month"
          :events="events"
          events-on-month-view="short"
          @ready="onViewChange"
          @view-change="onViewChange"
          @event-click="openExisting($event.raw)"
          @cell-click="openNew"
        />
      </div>

      <div class="card">
        <h3 class="font-semibold mb-3">Next 14 days</h3>
        <p v-if="!upcoming.length" class="text-sm text-mid">Nothing scheduled. Click a day to add a shift.</p>
        <ul class="space-y-2">
          <li v-for="s in upcoming" :key="s.id">
            <button class="w-full text-left text-sm flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-fg/5" @click="openExisting(s)">
              <span class="min-w-0">
                <span class="block truncate"><span v-if="s.recurrence_id" title="Repeating appointment">🔁 </span>{{ s.client_display_name }}</span>
                <span class="text-xs text-mid">{{ s.scheduled_date }}<template v-if="s.start_time"> · {{ s.start_time }}–{{ s.end_time || '?' }}</template></span>
              </span>
              <StatusBadge :status="STATUS_BADGE[s.status] || 'draft'" />
            </button>
          </li>
        </ul>
      </div>
    </div>

    <RecurringSeriesPanel
      v-if="auth.isAdmin"
      :key="seriesRefreshKey"
      :clients="clients"
      :workers="workers"
      @changed="refresh"
    />

    <CalendarFeedSettings />

    <ScheduledShiftModal
      v-if="modalOpen"
      :shift="selectedShift"
      :clients="clients"
      :workers="workers"
      :can-manage="auth.isAdmin"
      :default-date="selectedDate"
      @close="modalOpen = false"
      @changed="refresh"
      @create-note="goWriteNote"
      @edit-series="openSeries"
    />

    <RecurringSeriesModal
      v-if="editingSeries"
      :series-id="editingSeries.id"
      :clients="clients"
      :workers="workers"
      :default-end-from="editingSeries.from"
      @close="editingSeries = null"
      @changed="onSeriesChanged"
    />
  </div>
</template>

<style scoped>
/* vue-cal in the CareLane palette: the calendar sits on its card, today and the
   selected day in the tonal indicator, events as rounded chips. */
.carelane-cal :deep(.vuecal__header),
.carelane-cal :deep(.vuecal__cell),
.carelane-cal :deep(.vuecal__bg) { background: transparent; color: inherit; }
.carelane-cal :deep(.vuecal__title-bar) { background: rgb(var(--c-raised)); border-radius: 12px; min-height: 48px; font-weight: 600; }
.carelane-cal :deep(.vuecal__title-bar button) { color: rgb(var(--c-fg)); }
.carelane-cal :deep(.vuecal__arrow) { color: rgb(var(--c-fg)); }
.carelane-cal :deep(.vuecal__menu) { background: transparent; }
.carelane-cal :deep(.vuecal__view-btn) { color: rgb(var(--c-muted)); font-size: 14px; font-weight: 500; border-radius: 999px; padding: 6px 14px; border: none; }
.carelane-cal :deep(.vuecal__view-btn--active) { background: rgb(var(--c-indicator)); color: rgb(var(--c-on-indicator)); font-weight: 600; }
.carelane-cal :deep(.vuecal__weekdays-headings) { color: rgb(var(--c-muted)); font-weight: 500; }
.carelane-cal :deep(.vuecal__cell--today) { background: rgb(var(--c-indicator) / 0.55); }
.carelane-cal :deep(.vuecal__cell--selected) { background: rgb(var(--c-indicator)); }
.carelane-cal :deep(.vuecal__cell--out-of-scope) { color: rgb(var(--c-muted) / 0.6); }
.carelane-cal :deep(.vuecal__weekdays-headings),
.carelane-cal :deep(.vuecal__cell),
.carelane-cal :deep(.vuecal__cell::before),
.carelane-cal :deep(.vuecal__time-column),
.carelane-cal :deep(.vuecal__time-cell-line::before) { border-color: rgb(var(--c-rule)); }
.carelane-cal :deep(.vuecal__time-column) { color: rgb(var(--c-muted)); }
.carelane-cal :deep(.vuecal__no-event) { color: rgb(var(--c-muted)); }
.carelane-cal :deep(.vuecal__event) { border-radius: 8px; padding: 2px 6px; font-size: 12px; font-weight: 500; }
.carelane-cal :deep(.ev-scheduled) { background: rgb(var(--c-primary)); color: rgb(var(--c-on-primary)); }
.carelane-cal :deep(.ev-in_progress) { background: rgb(var(--c-warning)); color: rgb(var(--c-surface)); }
.carelane-cal :deep(.ev-completed) { background: rgb(var(--c-success) / 0.18); color: rgb(var(--c-success)); }
</style>
