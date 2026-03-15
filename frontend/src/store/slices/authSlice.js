/**
 * authSlice.js — Redux slice for authentication state.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS A SLICE?
 * ─────────────────────────────────────────────────────────────────────────────
 * A "slice" is a self-contained piece of the global Redux store that owns:
 *   1. initialState  — what the data looks like before anything happens
 *   2. reducers      — synchronous state updates (e.g. clearError)
 *   3. extraReducers — reactions to async thunk results (pending/fulfilled/rejected)
 *
 * createSlice() auto-generates action creators from reducers, so you never have
 * to write { type: 'auth/clearError' } manually — just call clearError().
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * TOKEN STORAGE STRATEGY — three layers, each with a different purpose:
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *   tokenStore.js (in-memory + localStorage)
 *     → Used by the NETWORK LAYER (axiosInstance.js).
 *     → Synchronous reads — no async delay, no stale value between renders.
 *     → Must always be updated FIRST before Redux state.
 *
 *   Redux state (this file)
 *     → Used by REACT COMPONENTS for conditional rendering (e.g. show/hide login).
 *     → Asynchronous — only updated after the reducer runs.
 *
 *   localStorage
 *     → Persistence across page refreshes.
 *     → tokenStore reads from it on startup to pre-fill its in-memory variables.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS createAsyncThunk?
 * ─────────────────────────────────────────────────────────────────────────────
 * createAsyncThunk(actionName, asyncFunction) creates a "thunk" — a function
 * that you dispatch just like a regular action, but it can do async work first.
 *
 * When you dispatch(login({ email, password })):
 *   1. Redux dispatches { type: 'auth/login/pending' }   → sets loading = true
 *   2. The async function runs (API call)
 *   3a. If it resolves → dispatches { type: 'auth/login/fulfilled', payload: result }
 *   3b. If it throws   → dispatches { type: 'auth/login/rejected',  error: message }
 *
 * You handle these three cases in extraReducers using builder.addCase().
 */

import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import { authApi } from '../../api/authApi'
import { setTokens, clearTokens, getAccessToken, getRefreshToken } from '../../api/tokenStore'

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Safely reads and JSON-parses a value from localStorage. */
const getStored = (key) => {
  try {
    const v = localStorage.getItem(key)
    return v ? JSON.parse(v) : null
  } catch {
    return null
  }
}

// One-time migration: if an old single 'token' key exists, upgrade it.
const legacyToken = localStorage.getItem('token')
if (!getAccessToken() && legacyToken) {
  setTokens(legacyToken, null)
  localStorage.removeItem('token')
}

// ── Initial State ─────────────────────────────────────────────────────────────
// This is what state.auth looks like when the app first loads.
// We pre-fill from tokenStore / localStorage so the user stays logged in
// across page refreshes without making another API call.
const initialState = {
  user:         getStored('user'),          // { id, name, email } or null
  accessToken:  getAccessToken(),           // short-lived JWT (15 min)
  refreshToken: getRefreshToken(),          // long-lived JWT (7 days)
  expiresIn:    getStored('expiresIn'),     // seconds until access token expires
  users:        [],                         // all registered users (for assignee picker)
  loading:      false,                      // true while any API call is in-flight
  error:        null,                       // last error message string
}

// ── Async Thunks ──────────────────────────────────────────────────────────────
// Each thunk wraps one API call. The second argument is the async function.
// Whatever it returns becomes action.payload in the fulfilled case.

/** Sends POST /api/auth/login, returns { accessToken, refreshToken, expiresIn, user } */
export const login = createAsyncThunk(
  'auth/login',
  async (params) => authApi.login(params.email, params.password)
)

/** Sends POST /api/auth/register, returns same shape as login */
export const register = createAsyncThunk(
  'auth/register',
  async (params) => authApi.register(params.name, params.email, params.password)
)

/** Sends POST /api/auth/refresh with the current refresh token */
export const refresh = createAsyncThunk(
  'auth/refresh',
  async (refreshToken) => authApi.refresh(refreshToken)
)

/** Fetches GET /api/users/me — the currently logged-in user's profile */
export const fetchCurrentUser = createAsyncThunk(
  'auth/fetchCurrentUser',
  async () => authApi.getMe()
)

/** Fetches GET /api/users — list of all users for the assignee picker */
export const fetchUsers = createAsyncThunk(
  'auth/fetchUsers',
  async () => authApi.getUsers()
)

/** Logout is synchronous on the client (no server call needed) */
export const logout = createAsyncThunk('auth/logout', async () => {})

// ── Slice ─────────────────────────────────────────────────────────────────────

const authSlice = createSlice({
  name: 'auth',
  initialState,

  // ── Synchronous reducers ──────────────────────────────────────────────────
  // These handle plain dispatch(action()) calls with no async work.
  // RTK uses Immer here, so you can write state.error = null directly —
  // Immer converts it to an immutable update under the hood.
  reducers: {
    clearError: (state) => {
      state.error = null
    },
  },

  // ── Async reducers ────────────────────────────────────────────────────────
  // extraReducers handles the three auto-generated cases for each thunk:
  //   thunk.pending    → API call just started
  //   thunk.fulfilled  → API call succeeded; action.payload = return value
  //   thunk.rejected   → API call failed;    action.error.message = error string
  extraReducers: (builder) => {

    /**
     * applyAuth — shared handler for login, register, and token refresh.
     *
     * Called with action.payload = { accessToken, refreshToken, expiresIn, user }
     *
     * ORDER MATTERS:
     *   1. setTokens() first — the network layer (axiosInstance.js) reads
     *      from tokenStore synchronously. If we updated Redux first, there would
     *      be a tiny window where the network layer still has the old token.
     *   2. localStorage — persist non-token user info across refreshes.
     *   3. Redux state  — update the reactive layer for React components.
     */
    const applyAuth = (state, action) => {
      const p = action.payload
        
      // Step 1: synchronous write to tokenStore (network layer reads from here)
      setTokens(p.accessToken, p.refreshToken)

      // Step 2: persist human-readable fields (tokens are already in localStorage via setTokens)
      if (p.expiresIn != null) localStorage.setItem('expiresIn', JSON.stringify(p.expiresIn))
      if (p.user)              localStorage.setItem('user', JSON.stringify(p.user))

      // Step 3: mirror into Redux for React components to react to
      state.accessToken  = p.accessToken
      state.refreshToken = p.refreshToken
      state.expiresIn    = p.expiresIn
      state.user         = p.user
      state.error        = null
      state.loading      = false
    }

    builder
      // ── Login ──────────────────────────────────────────────────────────────
      .addCase(login.pending,   (state)          => { state.loading = true; state.error = null })
      .addCase(login.fulfilled, applyAuth)
      .addCase(login.rejected,  (state, action)  => {
        state.loading = false
        state.error   = action.error.message || 'Login failed'
      })

      // ── Register ───────────────────────────────────────────────────────────
      .addCase(register.pending,   (state)         => { state.loading = true; state.error = null })
      .addCase(register.fulfilled, applyAuth)
      .addCase(register.rejected,  (state, action) => {
        state.loading = false
        state.error   = action.error.message || 'Registration failed'
      })

      // ── Token Refresh ──────────────────────────────────────────────────────
      // fulfilled: same as login — update tokens everywhere
      // rejected:  refresh token expired → wipe all auth state → user must re-login
      .addCase(refresh.fulfilled, applyAuth)
      .addCase(refresh.rejected,  (state) => {
        clearTokens()                        // wipe tokenStore + localStorage
        localStorage.removeItem('expiresIn')
        localStorage.removeItem('user')
        state.accessToken  = null
        state.refreshToken = null
        state.user         = null
      })

      // ── Current User Profile ───────────────────────────────────────────────
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload
        localStorage.setItem('user', JSON.stringify(action.payload))
      })

      // ── All Users (assignee dropdown) ──────────────────────────────────────
      .addCase(fetchUsers.fulfilled, (state, action) => {
        state.users = action.payload
      })

      // ── Logout ─────────────────────────────────────────────────────────────
      .addCase(logout.fulfilled, (state) => {
        clearTokens()
        localStorage.removeItem('expiresIn')
        localStorage.removeItem('user')
        state.accessToken  = null
        state.refreshToken = null
        state.user         = null
        state.users        = []
      })
  },
})

// ── Action Exports ────────────────────────────────────────────────────────────
// Synchronous action creators (auto-generated by createSlice from reducers above)
export const { clearError } = authSlice.actions

// ── Selectors ─────────────────────────────────────────────────────────────────
// Selectors are plain functions: (globalState) → somePiece
//
// Why write selectors instead of reading state.auth.user directly in components?
//   1. If the state shape changes, you fix it in ONE place (here), not in every component.
//   2. Components never need to know the slice is called "auth".
//   3. Selectors can compute derived values (memoised with createSelector if needed).
//
// Usage in a component:
//   const user = useAppSelector(selectUser)
export const selectToken       = (state) => state.auth.accessToken
export const selectUser        = (state) => state.auth.user
export const selectUsers       = (state) => state.auth.users
export const selectAuthLoading = (state) => state.auth.loading
export const selectAuthError   = (state) => state.auth.error

export default authSlice.reducer
