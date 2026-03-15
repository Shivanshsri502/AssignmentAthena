/**
 * axiosInstance.js — Axios setup for the entire application.
 *
 * Two instances are exported:
 *
 *   publicAxios  — for unauthenticated endpoints (login, register, refresh).
 *                  No Authorization header. No refresh retry logic.
 *
 *   api (default) — for every authenticated endpoint.
 *                   Has two interceptors:
 *                     1. REQUEST  interceptor  → attaches Bearer token from tokenStore
 *                     2. RESPONSE interceptor  → on 401/403 refreshes token + retries;
 *                                                on other errors extracts a readable message
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY TWO INSTANCES?
 * ─────────────────────────────────────────────────────────────────────────────
 * If we used one instance for everything, the response interceptor would
 * intercept the /refresh call itself. A 401 on the refresh endpoint would
 * trigger another refresh → infinite loop. Keeping public endpoints on a
 * separate instance breaks that cycle.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * HOW AXIOS INTERCEPTORS WORK
 * ─────────────────────────────────────────────────────────────────────────────
 * axios.interceptors.request.use(onFulfilled, onRejected)
 *   onFulfilled receives the Axios config object.
 *   Whatever you return becomes the new config for the actual request.
 *
 * axios.interceptors.response.use(onFulfilled, onRejected)
 *   onFulfilled receives the full Axios response ({ data, status, headers, config, ... }).
 *   onRejected  receives an AxiosError (error.response, error.config, etc.).
 *   Whatever you return/resolve from either handler is what the calling code gets back.
 *   Returning Promise.reject(...) propagates the error.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * RACE CONDITION GUARD (parallel 401s)
 * ─────────────────────────────────────────────────────────────────────────────
 * When N requests all fail with 401 simultaneously, only ONE refresh call is
 * fired. The other N-1 await the same Promise via `refreshingPromise`, then
 * read the already-updated token from tokenStore.
 */

import axios from 'axios'
import { getAccessToken, getRefreshToken, setTokens, clearTokens } from './tokenStore'

// ── Shared Axios defaults ─────────────────────────────────────────────────────
// baseURL is empty → Vite's dev-server proxy forwards /api/* to Spring Boot.
// Axios serialises plain-object `data` as JSON automatically when the
// Content-Type is application/json.
const DEFAULTS = {
  baseURL: '',
  headers: { 'Content-Type': 'application/json' },
}

// ── Public instance (no auth, no retry logic) ─────────────────────────────────
export const publicAxios = axios.create(DEFAULTS)

// Extract the error message from any public-endpoint failure
publicAxios.interceptors.response.use(
  (response) => response.data,           // unwrap so callers receive data directly
  (error) => Promise.reject(extractError(error))
)

// ── Authenticated instance ─────────────────────────────────────────────────────
const api = axios.create(DEFAULTS)

// ── REQUEST interceptor — attach the Bearer token ──────────────────────────────
//
// config.headers is an AxiosHeaders object that supports direct property assignment.
// We read from tokenStore (plain JS variable) because it is synchronous and
// always reflects the latest token, even immediately after a refresh.
api.interceptors.request.use(
  (config) => {
    const token = getAccessToken()
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error)
)

// Singleton Promise while a token refresh is in flight.
// Shared across all concurrent failing requests so only one /refresh call fires.
let refreshingPromise = null

// ── RESPONSE interceptor — unwrap data, handle 401/403, extract error messages ─
api.interceptors.response.use(

  // ── Success path ─────────────────────────────────────────────────────────────
  // Axios wraps every response in { data, status, headers, config, ... }
  // Returning response.data here means callers receive the JSON payload directly,
  // just like they would with a plain fetch that called .json().
  (response) => response.data,

  // ── Error path ───────────────────────────────────────────────────────────────
  async (error) => {
    const originalRequest = error.config

    // ── Token expired / forbidden → try to refresh ────────────────────────────
    // _retry flag prevents an infinite loop if the retry itself returns 401.
    if (
      (error.response?.status === 401 || error.response?.status === 403) &&
      !originalRequest._retry
    ) {
      originalRequest._retry = true

      const refreshed = await attemptRefresh()

      if (!refreshed) {
        // Refresh token expired or missing — session is over.
        redirectToLogin()
        return Promise.reject(new Error('Session expired. Please log in again.'))
      }

      // tokenStore was updated synchronously inside the Redux reducer.
      // Attach the new token and resend the original request.
      originalRequest.headers.Authorization = `Bearer ${getAccessToken()}`
      return api(originalRequest)       // re-runs through both interceptors again
    }

    // ── All other errors — extract a human-readable message ──────────────────
    return Promise.reject(extractError(error))
  }
)

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Calls POST /api/auth/refresh exactly once, even when several requests fail
 * at the same time. Extra callers wait on the existing Promise.
 *
 * Success: Redux reducer fires refresh.fulfilled → calls setTokens()
 *          → tokenStore's _accessToken is immediately updated.
 * Failure: Redux fires logout → clearTokens() → returns false.
 */
async function attemptRefresh() {
  // If a refresh is already running, wait for it then check whether it worked.
  if (refreshingPromise) {
    await refreshingPromise
    return Boolean(getAccessToken())
  }

  const currentRefreshToken = getRefreshToken()
  if (!currentRefreshToken) return false

  // Lazy-import to avoid circular dependencies at module initialisation time.
  // (axiosInstance → authSlice → axiosInstance would create a cycle at load.)
  const { store }           = await import('../store')
  const { refresh, logout } = await import('../store/slices/authSlice')

  let resolveRefreshing
  refreshingPromise = new Promise((resolve) => { resolveRefreshing = resolve })

  try {
    const result = await store.dispatch(refresh(currentRefreshToken))

    if (refresh.rejected.match(result)) {
      await store.dispatch(logout())
      return false
    }

    // refresh.fulfilled → reducer already called setTokens(newAccess, newRefresh)
    return Boolean(getAccessToken())
  } catch {
    await store.dispatch(logout())
    return false
  } finally {
    refreshingPromise = null
    resolveRefreshing()     // unblock all waiting callers
  }
}

/**
 * Pulls the most useful error message out of an Axios error.
 * Priority: server JSON body > HTTP status text > error.message
 */
function extractError(error) {
  const data = error.response?.data
  const msg  = data?.message || data?.error || error.message || 'Request failed'
  return new Error(msg)
}

/**
 * Hard redirect to /login. Safe to call outside React's render cycle.
 * Guards against an infinite redirect loop if /login itself triggers a fetch.
 */
function redirectToLogin() {
  if (window.location.pathname !== '/login') {
    window.location.href = '/login'
  }
}

export default api
