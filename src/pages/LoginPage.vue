<script setup>
import { ref, nextTick, onMounted } from 'vue'
import axios from 'axios'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '../stores/auth.js'
import BrandLogo from '../components/BrandLogo.vue'

const auth = useAuthStore()
const router = useRouter()
const route = useRoute()
const username = ref('')
const password = ref('')
const token = ref('')
const totpRequired = ref(false)
const useRecovery = ref(false)
const tokenInput = ref(null)
const error = ref('')
const busy = ref(false)
const passkeyBusy = ref(false)
const supportsPasskeys = ref(false)
// Public-demo details (from GET /auth/config). When set, the form is pre-filled
// and a note invites the visitor to just sign in.
const demo = ref(null)

onMounted(async () => {
  supportsPasskeys.value = auth.supportsPasskeys()
  try {
    const res = await axios.get('/api/v1/auth/config', { withCredentials: true })
    if (res.data.data?.demo) {
      demo.value = res.data.data
      // Pre-fill the shared demo credentials so the visitor can just press Sign in.
      username.value = res.data.data.demo_username
      password.value = res.data.data.demo_password
    }
  } catch { /* not a demo, or offline — sign in normally */ }
})

/**
 * Resolve the post-login redirect target safely. Only same-site, single-slash
 * absolute paths are allowed; anything else (a protocol-relative `//evil.com`,
 * an absolute URL, a non-string) falls back to the dashboard — closing the
 * open-redirect via a crafted `?redirect=` link.
 */
function safeRedirect () {
  const r = route.query.redirect
  return typeof r === 'string' && /^\/(?!\/)/.test(r) ? r : '/'
}

async function submit () {
  busy.value = true
  error.value = ''
  try {
    const code = totpRequired.value ? token.value.trim() : undefined
    const { totpRequired: needs2fa } = await auth.login(username.value, password.value, code || undefined)
    if (needs2fa) {
      // The password was right; the account also has an authenticator app on.
      totpRequired.value = true
      token.value = ''
      await nextTick()
      tokenInput.value?.focus()
      return
    }
    router.push(safeRedirect())
  } catch (err) {
    error.value = err.response?.data?.error?.message || 'Sign-in failed. Check your connection and try again.'
  } finally {
    busy.value = false
  }
}

/** Switch the second step between the 6-digit code and a recovery code. */
async function toggleRecovery () {
  useRecovery.value = !useRecovery.value
  token.value = ''
  error.value = ''
  await nextTick()
  tokenInput.value?.focus()
}

/** Back to the username and password, from the code step. */
function startOver () {
  totpRequired.value = false
  useRecovery.value = false
  token.value = ''
  password.value = ''
  error.value = ''
}

async function signInWithPasskey () {
  passkeyBusy.value = true
  error.value = ''
  try {
    await auth.loginWithPasskey()
    router.push(safeRedirect())
  } catch (err) {
    // A user cancelling the prompt is not an error worth shouting about.
    if (err.name === 'NotAllowedError' || err.name === 'AbortError') return
    error.value = err.response?.data?.error?.message || 'Passkey sign-in failed or was cancelled.'
  } finally {
    passkeyBusy.value = false
  }
}
</script>

<template>
  <div class="min-h-screen flex items-center justify-center p-4">
    <div class="card w-full max-w-sm">
      <div class="mb-6">
        <BrandLogo size="md" tags class="mb-3" />
        <p class="text-xs text-mid">NDIS support worker management</p>
      </div>

      <div v-if="demo" class="mb-5 rounded-xl border border-accent/40 bg-accent/10 p-4 space-y-1">
        <p class="text-sm font-medium text-accent">Welcome to the CareLane demo</p>
        <p class="text-xs text-mid">
          This is a public demo with example data. Just press <span class="font-medium text-fg">Sign in</span> to look around.
          The demo login is <code>{{ demo.demo_username }}</code> / <code>{{ demo.demo_password }}</code> (already filled in).
          There's also a support-worker view: sign in as <code>{{ demo.demo_worker_username }}</code> / <code>{{ demo.demo_password }}</code>.
        </p>
        <p class="text-xs text-mid">Everything resets periodically, so feel free to add and change things.</p>
      </div>

      <!-- Step 2: the authenticator app's code, or a recovery code. -->
      <form v-if="totpRequired" class="space-y-4" @submit.prevent="submit">
        <div>
          <h1 class="text-lg font-semibold">{{ useRecovery ? 'Enter a recovery code' : 'Enter your code' }}</h1>
          <p class="text-sm text-mid mt-1">
            {{ useRecovery
              ? 'Use one of the recovery codes you saved when you turned on the authenticator app. Each works once.'
              : 'Open your authenticator app and enter the 6-digit code for CareLane.' }}
          </p>
        </div>
        <div>
          <label class="label" for="token">{{ useRecovery ? 'Recovery code' : 'Authentication code' }}</label>
          <input dir="auto"
            id="token"
            ref="tokenInput"
            v-model="token"
            class="input tracking-widest"
            :autocomplete="useRecovery ? 'off' : 'one-time-code'"
            :inputmode="useRecovery ? 'text' : 'numeric'"
            :placeholder="useRecovery ? 'a1b2-c3d4-e5f6-7a8b-9c0d' : '123456'"
            required
          />
        </div>
        <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
        <button class="btn-primary w-full" :disabled="busy">{{ busy ? 'Checking…' : 'Verify' }}</button>
        <div class="flex items-center justify-between gap-2">
          <button type="button" class="btn-text" @click="startOver">Back</button>
          <button type="button" class="btn-text" @click="toggleRecovery">
            {{ useRecovery ? 'Use the 6-digit code' : 'Use a recovery code' }}
          </button>
        </div>
      </form>

      <!-- Step 1: a passkey first, then the password. -->
      <template v-else>
        <template v-if="supportsPasskeys">
          <button type="button" class="btn-primary w-full" :disabled="busy || passkeyBusy" @click="signInWithPasskey">
            {{ passkeyBusy ? 'Waiting for passkey…' : 'Sign in with a passkey' }}
          </button>
          <div class="flex items-center gap-3 my-5">
            <span class="h-px flex-1 bg-fg/10"></span>
            <span class="text-xs text-mid">or use your password</span>
            <span class="h-px flex-1 bg-fg/10"></span>
          </div>
        </template>

        <form class="space-y-4" @submit.prevent="submit">
          <div>
            <label class="label" for="username">Username</label>
            <input dir="auto" id="username" v-model="username" class="input" autocomplete="username" autocapitalize="none" spellcheck="false" required />
          </div>
          <div>
            <label class="label" for="password">Password</label>
            <input id="password" v-model="password" type="password" class="input" autocomplete="current-password" required />
          </div>
          <p v-if="error" class="text-sm text-danger" role="alert">{{ error }}</p>
          <button :class="supportsPasskeys ? 'btn-ghost' : 'btn-primary'" class="w-full" :disabled="busy || passkeyBusy">{{ busy ? 'Signing in…' : 'Sign in' }}</button>
        </form>
      </template>

      <p class="text-xs text-mid mt-6 text-center">
        Are you a participant? <a href="/portal/login" class="text-accent hover:underline">Open the participant portal</a>
      </p>
    </div>
  </div>
</template>
