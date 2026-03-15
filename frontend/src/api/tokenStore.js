/**
 * Central token registry — the single source of truth for auth tokens.
 *
 * Why a separate module?
 *   Redux state is asynchronous: a reducer fires, subscribers are notified, and only
 *   then does store.getState() reflect the new value.  Between a successful token refresh
 *   and the next store.getState() call, parallel in-flight requests could still read the
 *   stale access token.
 *
 *   This module holds tokens in plain JS variables — reads and writes are synchronous and
 *   instant.  Every authenticated fetch reads from here; every login/refresh/logout writes
 *   here.  Redux state is kept in sync separately (for UI components) but is NOT the
 *   source used by the network layer.
 *
 * No imports — zero dependency, no circular-import risk.
 */

let _accessToken = localStorage.getItem('accessToken') || null
let _refreshToken = localStorage.getItem('refreshToken') || null

// ── Readers ───────────────────────────────────────────────────────────────────

/** Returns the current access token (or null if not authenticated). */
export function getAccessToken() {
  return _accessToken
}

/** Returns the current refresh token (or null). */
export function getRefreshToken() {
  return _refreshToken
}

/** True when a valid-looking access token is present. */
export function isAuthenticated() {
  return Boolean(_accessToken)
}

// ── Writers ───────────────────────────────────────────────────────────────────

/**
 * Called by authSlice on login, register, and token refresh.
 * Updates the in-memory variables AND persists to localStorage in one synchronous call.
 */
export function setTokens(accessToken, refreshToken) {
  _accessToken = accessToken
  _refreshToken = refreshToken

  if (accessToken) {
    localStorage.setItem('accessToken', accessToken)
  } else {
    localStorage.removeItem('accessToken')
  }
  if (refreshToken) {
    localStorage.setItem('refreshToken', refreshToken)
  } else {
    localStorage.removeItem('refreshToken')
  }
}

/**
 * Clears both tokens from memory and localStorage.
 * Called by authSlice on logout or when refresh fails.
 */
export function clearTokens() {
  setTokens(null, null)
}
