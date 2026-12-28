import axios from 'axios'
import { useAuthStore } from '../stores/auth.js'
import { useToastStore } from '../stores/toast.js'
import router from '../router/index.js'
import { isOnline } from './connectivity.js'
import { shareWrite, trackWrite } from './inflight.js'

const client = axios.create({
  baseURL: '/api/v1',
  withCredentials: true
})

client.interceptors.request.use(config => {
  const auth = useAuthStore()
  if (auth.csrfToken && !['get', 'head', 'options'].includes(config.method)) {
    config.headers['x-csrf-token'] = auth.csrfToken
  }
  return config
})

client.interceptors.response.use(
  res => res,
  err => {
    const status = err.response?.status
    const error = err.response?.data?.error
    const offline = !isOnline()
    // Never hijack navigation into the staff login while the user is in the
    // participant portal — the portal is a separate auth surface with its own
    // 401 handling (see usePortalApi). Keyed off the URL so it is reliable even
    // before the router has resolved its first navigation.
    const inPortal = typeof window !== 'undefined' && window.location.pathname.startsWith('/portal')
    // On a fresh load of /login the router has not resolved yet, so check the
    // URL too: the session probe's 401 there is expected, not worth a toast.
    const onLogin = router.currentRoute.value.name === 'login' ||
      (typeof window !== 'undefined' && window.location.pathname === '/login')
    if (status === 401 && !inPortal && !onLogin) {
      useAuthStore().clear()
      router.push({ name: 'login', query: { redirect: router.currentRoute.value.fullPath } })
    } else if (status === 401 && onLogin && err.config?.method === 'get') {
      // Signed out on the login page: nothing to say.
    } else if (status === 409 && error?.code === 'STALE_EDIT') {
      // Someone saved this record on another device since it was loaded here.
      useToastStore().push(error.message, 'warning')
    } else if (error?.message) {
      useToastStore().push(error.message, 'error')
    } else if (!err.response && !offline) {
      // Genuinely offline failures are expected and surfaced by the offline
      // indicator — only flag a network error when we believe we're online.
      useToastStore().push('Could not reach CareLane. Check the connection and try again.', 'error')
    }
    return Promise.reject(err)
  }
)

/**
 * Request options for an edit. `version` is the record's `updated_at` as it
 * was loaded; the server refuses the edit when the record changed since.
 * @param {{version?:string|null}} [opts]
 */
function editConfig (opts) {
  if (!opts || !('version' in opts)) return undefined
  return { headers: { 'If-Match': `"${opts.version ?? ''}"` } }
}

/**
 * Centralized API access. All responses use the `{ success, data, meta }`
 * envelope; these helpers unwrap it. Writes that are identical to one still
 * running join it, so a double click saves once.
 */
export function useApi () {
  const unwrap = res => res.data
  return {
    raw: client,
    get: (url, params) => client.get(url, { params }).then(unwrap),
    post: (url, body, config) => shareWrite('post', url, body, () => client.post(url, body, config)).then(unwrap),
    // `opts.version`: the loaded record's updated_at, for the stale-edit check.
    put: (url, body, opts) => shareWrite('put', url, body, () => client.put(url, body, editConfig(opts))).then(unwrap),
    del: (url, body) => shareWrite('delete', url, body, () => client.delete(url, body ? { data: body } : undefined)).then(unwrap),
    upload: (url, formData) => trackWrite(() => client.post(url, formData, { headers: { 'Content-Type': 'multipart/form-data' } })).then(unwrap)
  }
}
