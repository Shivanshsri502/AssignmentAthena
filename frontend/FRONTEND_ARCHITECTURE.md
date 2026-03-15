# Frontend Architecture — Complete Deep Dive

> Stack: React 18 · Redux Toolkit · Axios · Ant Design · Vite

---

## Table of Contents

1. [Folder Structure](#1-folder-structure)
2. [Layer Architecture — How All Pieces Connect](#2-layer-architecture)
3. [Token Management — Three-Layer System](#3-token-management---three-layer-system)
4. [Axios — Instances and Interceptors](#4-axios---instances-and-interceptors)
5. [Redux — State Management](#5-redux---state-management)
6. [Complete Request Flow — Login to API Call](#6-complete-request-flow---login-to-api-call)
7. [Token Refresh Flow — Step by Step](#7-token-refresh-flow---step-by-step)
8. [Race Condition Guard — Parallel 401s](#8-race-condition-guard---parallel-401s)
9. [Redux Slices Deep Dive](#9-redux-slices-deep-dive)
10. [Component → Redux → API Pattern](#10-component--redux--api-pattern)
11. [Routing and Guards](#11-routing-and-guards)
12. [Local State vs Redux — When to Use Which](#12-local-state-vs-redux---when-to-use-which)

---

## 1. Folder Structure

```
frontend/src/
│
├── api/                    ← All HTTP communication
│   ├── axiosInstance.js    ← Axios setup + interceptors (THE interceptor file)
│   ├── tokenStore.js       ← In-memory token registry (synchronous reads)
│   ├── authApi.js          ← login / register / refresh / getMe / getUsers
│   ├── projectsApi.js      ← project + member CRUD
│   └── tasksApi.js         ← task + comment + audit CRUD
│
├── store/                  ← Redux (global state)
│   ├── index.js            ← configureStore — assembles all slices
│   ├── hooks.js            ← useAppDispatch, useAppSelector
│   └── slices/
│       ├── authSlice.js    ← auth state: user, tokens, loading, error
│       ├── projectsSlice.js← projects + members state
│       └── tasksSlice.js   ← tasks list + pagination state
│
├── pages/                  ← Route-level components (full pages)
│   ├── Login.jsx
│   ├── Register.jsx
│   ├── Dashboard.jsx
│   ├── ProjectTasks.jsx
│   └── TaskDetailPage.jsx
│
├── components/             ← Reusable UI pieces
│   └── Layout.jsx          ← Sidebar + header shell
│
├── App.jsx                 ← Route definitions + auth guards
└── main.jsx                ← App bootstrap, Redux Provider
```

---

## 2. Layer Architecture

```
┌─────────────────────────────────────────────────────────┐
│                      REACT UI LAYER                     │
│  Pages  ←→  useAppSelector  ←→  Redux Store             │
│  Pages  ──►  dispatch(thunk)  ──► Redux Store            │
└─────────────────────────┬───────────────────────────────┘
                          │ dispatch(createAsyncThunk)
                          ▼
┌─────────────────────────────────────────────────────────┐
│                    API LAYER (api/)                     │
│  authApi / projectsApi / tasksApi                       │
│    calls → axiosInstance (authenticated)                │
│          → publicAxios   (login / register / refresh)   │
└─────────────────────────┬───────────────────────────────┘
                          │ Axios with interceptors
                          ▼
┌─────────────────────────────────────────────────────────┐
│              AXIOS INTERCEPTOR LAYER                    │
│  Request interceptor  → reads token from tokenStore     │
│                       → adds Authorization header       │
│  Response interceptor → unwraps response.data           │
│                       → on 401/403: refresh + retry     │
└─────────────────────────┬───────────────────────────────┘
                          │ fetch (native browser)
                          ▼
┌─────────────────────────────────────────────────────────┐
│              Spring Boot Backend (port 8080)            │
│  Auth Service  (port 8081)                              │
│  Task Service  (port 8080)                              │
└─────────────────────────────────────────────────────────┘
```

---

## 3. Token Management — Three-Layer System

Three places store tokens. Each has a different purpose. **They must always be updated in the correct order.**

### Layer 1 — `tokenStore.js` (in-memory, synchronous)

```js
// tokenStore.js
let _accessToken  = localStorage.getItem('accessToken')  || null
let _refreshToken = localStorage.getItem('refreshToken') || null

export function getAccessToken()  { return _accessToken  }
export function getRefreshToken() { return _refreshToken }

export function setTokens(accessToken, refreshToken) {
  _accessToken  = accessToken       // ← instant, synchronous write
  _refreshToken = refreshToken

  localStorage.setItem('accessToken',  accessToken)  // ← persisted to disk
  localStorage.setItem('refreshToken', refreshToken)
}

export function clearTokens() { setTokens(null, null) }
```

**Why plain JS variables and not Redux?**
Redux state is *asynchronous* — when a reducer runs, `store.getState()` reflects the update only after React re-renders. Between a successful refresh and the next `getState()` call, a parallel request could still read the **old** token. Plain variables have no such delay — the write and the next read are in the same synchronous call stack.

### Layer 2 — Redux State (`authSlice.js`)

```js
// Used by React COMPONENTS only — for conditional rendering
const token = useAppSelector(selectToken)  // re-renders when token changes
```

### Layer 3 — `localStorage`

Persistence across page refreshes. On boot, `tokenStore` reads from `localStorage` so the user stays logged in without a new login API call.

### The Three-Layer Update Order

This order is critical. It is enforced in `authSlice.js`'s `applyAuth` handler:

```js
// authSlice.js — called on login.fulfilled, register.fulfilled, refresh.fulfilled
const applyAuth = (state, action) => {
  const p = action.payload   // { accessToken, refreshToken, expiresIn, user }

  // ① tokenStore FIRST — the Axios interceptor reads this synchronously.
  //   If we updated Redux first, any in-flight retry request would still
  //   read the old token from tokenStore for a brief moment.
  setTokens(p.accessToken, p.refreshToken)

  // ② localStorage — persist user profile (tokens already saved by setTokens)
  localStorage.setItem('expiresIn', JSON.stringify(p.expiresIn))
  localStorage.setItem('user', JSON.stringify(p.user))

  // ③ Redux — update the reactive layer for React components
  state.accessToken  = p.accessToken
  state.refreshToken = p.refreshToken
  state.user         = p.user
  state.loading      = false
}
```

**Visual Timeline:**

```
refresh API responds with new tokens
         │
         ▼
authSlice.refresh.fulfilled fires
         │
         ├─① setTokens(newAccess, newRefresh)   ← tokenStore updated INSTANTLY
         │         tokenStore._accessToken = "eyJnew..."
         │         localStorage['accessToken'] = "eyJnew..."
         │
         ├─② localStorage.setItem('user', ...)
         │
         └─③ state.accessToken = "eyJnew..."    ← Redux updated (async)
                   ↓
              React re-renders (components see new token)

Meanwhile — retried API request reads getAccessToken():
  → returns "eyJnew..."  ✓  (tokenStore already has it from step ①)
```

---

## 4. Axios — Instances and Interceptors

### Two Axios Instances

```js
// axiosInstance.js

// ── Instance 1: publicAxios (no auth, no retry) ───────────────────────
export const publicAxios = axios.create({
  baseURL: '',
  headers: { 'Content-Type': 'application/json' },
})

// Unwrap response.data + extract error message
publicAxios.interceptors.response.use(
  (response) => response.data,
  (error)    => Promise.reject(extractError(error))
)

// ── Instance 2: api (authenticated, with retry) ───────────────────────
const api = axios.create({ /* same defaults */ })
```

**Why two separate instances?**
If login/register/refresh used the authenticated `api` instance, a 401 response from `/api/auth/refresh` would trigger another refresh → triggering another refresh → **infinite loop**. Separate instances cut this cycle completely.

### Request Interceptor — Token Injection

```js
// Runs BEFORE every outgoing request on the `api` instance
api.interceptors.request.use(
  (config) => {
    const token = getAccessToken()    // reads from tokenStore (synchronous)
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config                     // pass modified config to Axios
  },
  (error) => Promise.reject(error)   // forward request setup errors
)
```

**What `config` looks like before and after:**
```js
// BEFORE interceptor:
config = {
  method: 'get',
  url: '/api/projects',
  headers: { 'Content-Type': 'application/json' }
}

// AFTER interceptor:
config = {
  method: 'get',
  url: '/api/projects',
  headers: {
    'Content-Type': 'application/json',
    Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9...'   // ← added
  }
}
```

### Response Interceptor — Unwrap + Refresh + Error

```js
api.interceptors.response.use(

  // ── Success (2xx) ─────────────────────────────────────────────────────
  // Axios wraps every response in { data, status, headers, config, ... }
  // Returning response.data means callers receive the JSON payload directly.
  (response) => response.data,

  // ── Error ─────────────────────────────────────────────────────────────
  async (error) => {
    const originalRequest = error.config

    if (
      (error.response?.status === 401 || error.response?.status === 403) &&
      !originalRequest._retry    // ← prevents infinite retry loop
    ) {
      originalRequest._retry = true

      const refreshed = await attemptRefresh()

      if (!refreshed) {
        redirectToLogin()
        return Promise.reject(new Error('Session expired'))
      }

      // tokenStore already has the new token (set by authSlice reducer)
      originalRequest.headers.Authorization = `Bearer ${getAccessToken()}`
      return api(originalRequest)    // ← retry original request
    }

    // All other errors — extract a human-readable message
    return Promise.reject(extractError(error))
  }
)
```

**The `_retry` flag explained:**
Without it, if the retried request also fails with 401 (e.g. server is down), the interceptor would call `attemptRefresh()` again infinitely. Setting `_retry = true` on the config object ensures the interceptor skips refresh and immediately rejects on the second failure.

### Error Message Extraction

```js
function extractError(error) {
  const data = error.response?.data
  // Priority: server message > server error field > Axios message
  const msg  = data?.message || data?.error || error.message || 'Request failed'
  return new Error(msg)
}
```

**Example — Spring Boot returns:**
```json
{ "error": "Database error. Ensure PostgreSQL is running." }
```
The interceptor extracts `data.error` and throws `new Error("Database error...")`.

---

## 5. Redux — State Management

### What Redux Solves

Without Redux, shared data (like the logged-in user or project list) must be passed through props at every level — "prop drilling". Redux puts all shared data in one central store that any component can read directly.

```
Without Redux:
  App → Layout → Sidebar → ProjectList → ProjectItem (needs user.name)
        ↓ pass user prop at every level

With Redux:
  ProjectItem reads: const user = useAppSelector(selectUser)
  No prop drilling.
```

### Global State Shape

```js
{
  auth: {
    user:         { id: 1, name: "Alice", email: "alice@example.com" } | null,
    accessToken:  "eyJhbGci..."  | null,   // short-lived (15 min)
    refreshToken: "eyJhbGci..."  | null,   // long-lived (7 days)
    expiresIn:    900,                     // seconds
    users:        [...allUsers],           // for assignee dropdowns
    loading:      false,
    error:        null,
  },
  projects: {
    items:   [{ id, name, description, createdById, createdAt }],
    members: [{ userId, role, projectId }],
    loading: false,
    error:   null,
  },
  tasks: {
    items: [{ id, title, status, priority, assigneeId, ... }],
    pagination: { page: 0, size: 20, totalElements: 42, totalPages: 3 },
    loading: false,
    error:   null,
  }
}
```

### `configureStore` — How Slices Are Assembled

```js
// store/index.js
import { configureStore } from '@reduxjs/toolkit'
import authReducer     from './slices/authSlice'
import projectsReducer from './slices/projectsSlice'
import tasksReducer    from './slices/tasksSlice'

export const store = configureStore({
  reducer: {
    auth:     authReducer,     // manages state.auth.*
    projects: projectsReducer, // manages state.projects.*
    tasks:    tasksReducer,    // manages state.tasks.*
  },
  // configureStore automatically enables:
  //   Redux DevTools (browser extension)
  //   Immer (mutation-style reducer code)
  //   Thunk middleware (for async dispatch)
})
```

### `createSlice` — What It Does

```js
const authSlice = createSlice({
  name: 'auth',        // prefix for all auto-generated action types
  initialState,
  reducers: {
    // Synchronous action — dispatch(clearError())
    clearError: (state) => {
      state.error = null   // Immer converts this to an immutable update
    }
  },
  extraReducers: (builder) => {
    // Reactions to async thunk lifecycle events
    builder.addCase(login.fulfilled, applyAuth)
  }
})

// Auto-generated action creators:
export const { clearError } = authSlice.actions
// → clearError() returns { type: 'auth/clearError' }

export default authSlice.reducer
```

### `createAsyncThunk` — Async Operations

```js
// Define the thunk
export const login = createAsyncThunk(
  'auth/login',                            // ← action type prefix
  async (params) => {
    return authApi.login(params.email, params.password)  // ← must return/throw
  }
)

// Use in a component
const res = await dispatch(login({ email: 'a@a.com', password: '123' }))

// Three action types are auto-dispatched:
// 'auth/login/pending'    → immediately when dispatch() is called
// 'auth/login/fulfilled'  → when the async function resolves
// 'auth/login/rejected'   → when the async function throws
```

**Lifecycle:**
```
dispatch(login({ email, password }))
  │
  ├─ fires: { type: 'auth/login/pending' }
  │     reducer: state.loading = true
  │
  ├─ runs: authApi.login(email, password)
  │        → publicAxios.post('/api/auth/login', { email, password })
  │        → returns { accessToken, refreshToken, expiresIn, user }
  │
  └─ fires: { type: 'auth/login/fulfilled', payload: { accessToken, ... } }
        reducer (applyAuth):
          ① setTokens(accessToken, refreshToken)  ← tokenStore
          ② localStorage.setItem(...)
          ③ state.accessToken = accessToken        ← Redux
          state.loading = false
```

### Immer — Writing Immutable Updates Naturally

Redux requires state to be immutable. Without Immer you'd write:

```js
// ❌ Old Redux (verbose, error-prone)
case 'tasks/update':
  return {
    ...state,
    items: state.items.map(t =>
      t.id === action.payload.id ? action.payload : t
    )
  }
```

RTK includes Immer in every reducer — Immer intercepts "mutations" and creates a new immutable object:

```js
// ✅ RTK with Immer (simple, readable)
.addCase(updateTask.fulfilled, (state, action) => {
  const index = state.items.findIndex(t => t.id === action.payload.id)
  if (index >= 0) state.items[index] = action.payload  // ← looks like mutation
  // Immer converts this to: return { ...state, items: [...items with replacement] }
})
```

### Selectors — Reading State in Components

```js
// Define once in the slice
export const selectUser        = (state) => state.auth.user
export const selectToken       = (state) => state.auth.accessToken
export const selectAuthLoading = (state) => state.auth.loading

// Use in any component
const user    = useAppSelector(selectUser)
const loading = useAppSelector(selectAuthLoading)

// Component re-renders ONLY when the selected value changes.
// If selectUser returns the same reference, no re-render fires.
```

---

## 6. Complete Request Flow — Login to API Call

**Scenario: User logs in, then loads their project list.**

### Step 1 — Login

```
User submits the login form
  │
  ▼
Login.jsx
  dispatch(login({ email: 'a@a.com', password: '123' }))
  │
  ▼
authSlice thunk
  authApi.login(email, password)
  │
  ▼
authApi.js
  publicAxios.post('/api/auth/login', { email, password })
  │
  ▼
publicAxios response interceptor (success)
  → returns response.data = { accessToken, refreshToken, expiresIn, user }
  │
  ▼
authSlice reducer — login.fulfilled
  ① setTokens(accessToken, refreshToken)
     tokenStore._accessToken = "eyJnew..."
     localStorage['accessToken'] = "eyJnew..."
  ② localStorage.setItem('user', JSON.stringify(user))
  ③ state.accessToken = "eyJnew..."
     state.user = { id:1, name:"Alice", ... }
  │
  ▼
Login.jsx
  login.fulfilled.match(res) === true  →  navigate('/')
```

### Step 2 — Fetch Projects

```
Dashboard.jsx mounts
  │
  useEffect(() => { dispatch(fetchProjects()) }, [])
  │
  ▼
projectsSlice thunk
  projectsApi.list()
  │
  ▼
projectsApi.js
  api.get('/api/projects')
  │
  ▼
axiosInstance — REQUEST interceptor
  getAccessToken()         → "eyJnew..."  (from tokenStore)
  config.headers.Authorization = "Bearer eyJnew..."
  │
  ▼
HTTP GET /api/projects  with Authorization: Bearer eyJnew...
  │
  ▼
Spring Boot validates JWT → returns 200 { content: [...projects] }
  │
  ▼
axiosInstance — RESPONSE interceptor (success)
  returns response.data = [...projects]
  │
  ▼
projectsSlice reducer — fetchProjects.fulfilled
  state.items = [...projects]
  │
  ▼
Dashboard.jsx re-renders
  const projects = useAppSelector(s => s.projects.items)  → [...projects]
  Ant Design Table shows the project list
```

---

## 7. Token Refresh Flow — Step by Step

**Scenario: Access token expires. User tries to load tasks.**

```
ProjectTasks.jsx
  dispatch(fetchTasks({ projectId: 1 }))
  │
  ▼
tasksApi.list(1, null, null, 0, 20)
  api.get('/api/projects/1/tasks?page=0&size=20')
  │
  ▼
REQUEST interceptor
  Authorization: Bearer eyJexpired...   ← old token
  │
  ▼
Spring Boot → 401 Unauthorized
  │
  ▼
RESPONSE interceptor (error path)
  error.response.status === 401
  originalRequest._retry === undefined (first time)
  originalRequest._retry = true
  │
  ▼
attemptRefresh()
  │
  ├─ No other refresh in flight → refreshingPromise = new Promise(...)
  │
  ├─ getRefreshToken() → "eyJrefresh..."
  │
  ├─ store.dispatch(refresh("eyJrefresh..."))
  │    └─ authApi.refresh("eyJrefresh...")
  │         publicAxios.post('/api/auth/refresh', { refreshToken: "eyJrefresh..." })
  │         (publicAxios — no interceptor, no retry loop)
  │         → Spring Boot returns new { accessToken, refreshToken, ... }
  │
  ├─ authSlice reducer — refresh.fulfilled
  │    ① setTokens(newAccess, newRefresh)   ← tokenStore updated IMMEDIATELY
  │    ② localStorage updated
  │    ③ Redux state updated
  │
  ├─ refreshingPromise = null
  │  resolveRefreshing()   ← any waiting parallel requests unblock here
  │
  └─ returns true
  │
  ▼
originalRequest.headers.Authorization = `Bearer ${getAccessToken()}`
  → "Bearer eyJnewAccess..."
  │
  ▼
api(originalRequest)   ← retry the original GET /api/projects/1/tasks
  │
  ▼
Spring Boot → 200 OK  { content: [...tasks], totalElements: 42 }
  │
  ▼
tasksSlice reducer — fetchTasks.fulfilled
  state.items = [...tasks]
  state.pagination.totalElements = 42
```

**If the refresh token is also expired:**

```
publicAxios.post('/api/auth/refresh') → 401
  │
  ▼
authSlice reducer — refresh.rejected
  clearTokens()          ← tokenStore + localStorage cleared
  state.accessToken = null
  state.user = null
  │
  ▼
attemptRefresh() → store.dispatch(logout()) → returns false
  │
  ▼
RESPONSE interceptor
  refreshed === false
  redirectToLogin()       ← window.location.href = '/login'
```

---

## 8. Race Condition Guard — Parallel 401s

**Problem:** Imagine 3 requests (tasks, projects, user profile) all fire at nearly the same time after the token expires. All three get 401. Without a guard, all three would call `/api/auth/refresh` simultaneously — the first one to succeed would invalidate the others' refresh tokens (rotation), causing 2 of them to fail.

**Solution:** `refreshingPromise` singleton in `axiosInstance.js`.

```js
let refreshingPromise = null    // shared across ALL interceptor invocations

async function attemptRefresh() {
  // ── If a refresh is already running, wait for it ──────────────────────
  if (refreshingPromise) {
    await refreshingPromise          // ← requests 2 and 3 wait here
    return Boolean(getAccessToken()) // ← read the new token set by request 1
  }

  // ── Request 1 starts the refresh ─────────────────────────────────────
  let resolveRefreshing
  refreshingPromise = new Promise(resolve => { resolveRefreshing = resolve })

  try {
    const result = await store.dispatch(refresh(currentRefreshToken))
    if (refresh.rejected.match(result)) {
      await store.dispatch(logout())
      return false
    }
    return Boolean(getAccessToken())
  } finally {
    refreshingPromise = null    // ← clear singleton
    resolveRefreshing()         // ← wake up all waiting callers
  }
}
```

**Timeline:**
```
t=0ms   Request A fails with 401  →  starts refresh  →  refreshingPromise = Promise
t=1ms   Request B fails with 401  →  refreshingPromise != null  →  awaits it
t=2ms   Request C fails with 401  →  refreshingPromise != null  →  awaits it
t=150ms Refresh API responds
         authSlice reducer: setTokens(newToken)
         resolveRefreshing()        ← Promise resolves
t=151ms Request B wakes up → getAccessToken() → "eyJnew..."  → retries
t=151ms Request C wakes up → getAccessToken() → "eyJnew..."  → retries
```

Only **one** `/api/auth/refresh` call is made, regardless of how many requests fail simultaneously.

---

## 9. Redux Slices Deep Dive

### `authSlice` — Authentication

| State Field    | Type             | Purpose                                      |
|----------------|------------------|----------------------------------------------|
| `user`         | `object \| null` | Current user `{ id, name, email }`           |
| `accessToken`  | `string \| null` | JWT for API calls (used by UI checks)        |
| `refreshToken` | `string \| null` | Long-lived token for refresh                 |
| `users`        | `array`          | All users (for assignee dropdowns)           |
| `loading`      | `boolean`        | True during any auth API call                |
| `error`        | `string \| null` | Last auth error (shown in login form)        |

**Thunks:**
```js
login(params)           → POST /api/auth/login
register(params)        → POST /api/auth/register
refresh(refreshToken)   → POST /api/auth/refresh
fetchCurrentUser()      → GET  /api/users/me
fetchUsers()            → GET  /api/users
logout()                → (no API call, client-side only)
```

### `projectsSlice` — Projects + Members

| State Field | Type    | Purpose                                  |
|-------------|---------|------------------------------------------|
| `items`     | `array` | All projects the user can access         |
| `members`   | `array` | Members of the currently viewed project  |
| `loading`   | `bool`  | True during any project API call         |

**Key design decision — `addMember` re-fetches the list:**
```js
export const addMember = createAsyncThunk(
  'projects/addMember',
  async (params) => {
    await projectsApi.addMember(params.projectId, params.userId)
    return projectsApi.listMembers(params.projectId)  // ← re-fetch fresh list
    // Why? The server assigns the ROLE — we don't know what it will be.
    // Re-fetching guarantees UI always matches server reality.
  }
)
```

### `tasksSlice` — Task List + Pagination

**Pagination state:**
```js
pagination: {
  page:          0,    // 0-indexed (Spring Boot)
  size:          20,
  totalElements: 42,   // shown in Ant Design Table's "42 tasks" label
  totalPages:    3,
}
```

**How the Spring Page response maps to Redux state:**
```js
.addCase(fetchTasks.fulfilled, (state, action) => {
  // Backend returns: { content: Task[], totalElements, totalPages, number, size }
  state.items                    = action.payload.content
  state.pagination.page          = action.payload.number        // 0-indexed
  state.pagination.size          = action.payload.size
  state.pagination.totalElements = action.payload.totalElements
  state.pagination.totalPages    = action.payload.totalPages
})
```

**`clearTasks` prevents stale flash:**
```js
// ProjectTasks.jsx
useEffect(() => {
  dispatch(fetchTasks({ projectId }))
  return () => { dispatch(clearTasks()) }   // ← cleanup on unmount
}, [projectId])

// Without clearTasks: when navigating Project A → Project B,
// Project A's tasks would flash briefly before Project B's tasks load.
```

---

## 10. Component → Redux → API Pattern

**Standard pattern used everywhere:**

```jsx
// ProjectTasks.jsx

// ── 1. Read state ────────────────────────────────────────────────────────
const tasks   = useAppSelector(s => s.tasks.items)
const loading = useAppSelector(s => s.tasks.loading)

// ── 2. Dispatch thunk to trigger an API call ─────────────────────────────
const dispatch = useAppDispatch()
useEffect(() => { dispatch(fetchTasks({ projectId })) }, [projectId])

// ── 3. Handle the result (success / error) ───────────────────────────────
const handleCreate = async () => {
  try {
    // .unwrap() re-throws the error if the thunk was rejected,
    // so it works inside a regular try/catch.
    await dispatch(createTask({ projectId, title, description })).unwrap()
    message.success('Task created')
  } catch (err) {
    message.error(err.message)
  }
}

// ── 4. Render ─────────────────────────────────────────────────────────────
return (
  <Table
    dataSource={tasks}
    loading={loading}
    pagination={{
      total: pagination.totalElements,
      // ...
    }}
  />
)
```

**`dispatch().unwrap()` explained:**

```js
// dispatch(thunk) always resolves (never throws), even on rejection.
// It returns either the fulfilled value or a rejected action object.
const result = await dispatch(deleteTask(id))
// result.type === 'tasks/delete/rejected'  ← you'd have to check manually

// .unwrap() converts the rejected action into a thrown Error:
await dispatch(deleteTask(id)).unwrap()
// → throws Error('Task not found') if rejected
// → this works naturally inside try/catch
```

---

## 11. Routing and Guards

```jsx
// App.jsx
function PrivateRoute({ children }) {
  const token = useAppSelector(selectToken)  // from Redux
  if (!token) return <Navigate to="/login" replace />
  return <>{children}</>
}

function PublicRoute({ children }) {
  const token = useAppSelector(selectToken)
  if (token) return <Navigate to="/" replace />   // already logged in
  return <>{children}</>
}

<Routes>
  <Route path="/login"    element={<PublicRoute><Login /></PublicRoute>} />
  <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />

  <Route path="/" element={<PrivateRoute><Layout /></PrivateRoute>}>
    <Route index                                   element={<Dashboard />} />
    <Route path="projects/:projectId"              element={<ProjectTasks />} />
    <Route path="projects/:projectId/tasks/:taskId" element={<TaskDetailPage />} />
  </Route>
</Routes>
```

**Nested routes:** `Layout` renders `<Outlet />` which React Router fills with the matching child route. This is how the sidebar and header persist across page changes without unmounting.

---

## 12. Local State vs Redux — When to Use Which

| Data | Where | Why |
|------|-------|-----|
| Access token (for network layer) | `tokenStore` (in-memory) | Synchronous reads needed by Axios interceptor |
| Access token (for UI checks) | Redux `state.auth.accessToken` | Components need reactive updates |
| Token persistence | `localStorage` | Survive page refresh |
| Logged-in user | Redux | Multiple components need it (sidebar, assignee picker) |
| All users list | Redux | Multiple components need it |
| Project list | Redux | Multiple components (dashboard, sidebar) |
| Members of current project | Redux | Board page + create-task modal |
| Task list for current board | Redux | Board page (with pagination) |
| Individual task detail | Local `useState` | Only `TaskDetailPage` reads it |
| Comments on a task | Local `useState` | Only `TaskDetailPage` reads it; pagination is local |
| Audit log of a task | Local `useState` | Only `TaskDetailPage` reads it |
| Modal open/close | Local `useState` | Pure UI state, no need to share |
| Form field values | Ant Design `Form` | Form library manages this internally |

**Rule of thumb:** If more than one component needs the data, or it needs to survive a navigation, put it in Redux. If only one component ever reads it, `useState` is simpler and equally correct.

---

## Full Data Flow Summary

```
Browser starts
  ↓
main.jsx → <Provider store={store}> wraps the app
  ↓
authSlice initialState reads from tokenStore / localStorage
  → if accessToken exists in localStorage, user is "already logged in"
  → PrivateRoute sees state.auth.accessToken → renders the protected app

User navigates to /projects/5
  ↓
ProjectTasks.jsx mounts
  useEffect → dispatch(fetchTasks({ projectId: 5, page: 0 }))
                dispatch(fetchMembers(5))
  ↓
tasksApi.list(5, null, null, 0, 20)
  ↓
api.get('/api/projects/5/tasks?page=0&size=20')
  ↓
REQUEST interceptor → adds Bearer token from tokenStore
  ↓
Spring Boot Task Service → validates JWT → returns Spring Page
  ↓
RESPONSE interceptor → returns response.data
  ↓
tasksSlice.fetchTasks.fulfilled → stores content + pagination in Redux
  ↓
ProjectTasks.jsx re-renders → Ant Design Table shows tasks
  ↓
User clicks a task title
  ↓
navigate('/projects/5/tasks/42')
  ↓
TaskDetailPage.jsx mounts
  useEffect → tasksApi.get(42)          → local useState(task)
           → tasksApi.listComments(42)  → local useState(comments)
           → tasksApi.getAuditLog(42)   → local useState(auditLog)
  (no Redux involvement — data is local to this one page)
```
