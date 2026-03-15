# Frontend — Comprehensive Technical Document

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [High-Level Design (HLD)](#2-high-level-design-hld)
3. [Low-Level Design (LLD)](#3-low-level-design-lld)
4. [Redux Architecture — State Management Deep Dive](#4-redux-architecture--state-management-deep-dive)
5. [Token Management — The Central Token Store](#5-token-management--the-central-token-store)
6. [Authenticated Request Layer](#6-authenticated-request-layer)
7. [Kanban Board — Drag-and-Drop Deep Dive](#7-kanban-board--drag-and-drop-deep-dive)
8. [Component Architecture](#8-component-architecture)
9. [Routing & Navigation](#9-routing--navigation)
10. [API Layer Design](#10-api-layer-design)
11. [Build Tool & Dev Proxy (Vite)](#11-build-tool--dev-proxy-vite)
12. [UI Library — Ant Design](#12-ui-library--ant-design)
13. [Key User Flows — End to End](#13-key-user-flows--end-to-end)
14. [Design Patterns Used](#14-design-patterns-used)

---

## 1. System Overview

The frontend is a **React 18** single-page application (SPA) styled with **Ant Design** and powered by **Redux Toolkit** for state management. It communicates with two Spring Boot microservices through a **Vite dev-server proxy**.

| Property | Value |
|---|---|
| **Framework** | React 18 |
| **Build Tool** | Vite |
| **Language** | JavaScript (ES2022+) |
| **State Management** | Redux Toolkit (RTK) |
| **UI Library** | Ant Design 5.x |
| **Drag-and-Drop** | @dnd-kit/core + @dnd-kit/sortable |
| **Routing** | React Router DOM v6 |
| **HTTP Client** | Native `fetch` API (custom wrapper) |
| **Dev Port** | 3000 |

---

## 2. High-Level Design (HLD)

### 2.1 Architecture Overview

```
┌──────────────────────────────────────────────────────────────────────┐
│                     BROWSER (React SPA)                              │
│                                                                      │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                   React Component Tree                      │    │
│  │                                                             │    │
│  │  App (BrowserRouter + ConfigProvider)                       │    │
│  │   ├── PublicRoute (Login, Register)                         │    │
│  │   └── PrivateRoute → AppLayout                              │    │
│  │        ├── Sidebar (fixed nav menu)                         │    │
│  │        ├── Header (user dropdown)                           │    │
│  │        └── Content (Outlet → page components)              │    │
│  │             ├── Dashboard   (project grid)                  │    │
│  │             └── ProjectTasks                                │    │
│  │                  ├── KanbanBoard (drag-drop columns)        │    │
│  │                  ├── Task Table (list view)                 │    │
│  │                  ├── Members Tab                            │    │
│  │                  └── TaskTicketDrawer (Jira-style panel)    │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                         ▲                                           │
│                         │ dispatch() / useSelector()                │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                   Redux Store                               │    │
│  │   ┌──────────────┐ ┌──────────────┐ ┌──────────────┐       │    │
│  │   │  authSlice   │ │projectsSlice │ │  tasksSlice  │       │    │
│  │   │  user        │ │  items[]     │ │  items[]     │       │    │
│  │   │  accessToken │ │  members[]   │ │  auditLog[]  │       │    │
│  │   │  refreshToken│ │  loading     │ │  loading     │       │    │
│  │   └──────────────┘ └──────────────┘ └──────────────┘       │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                         ▲                                           │
│                         │ createAsyncThunk                          │
│  ┌─────────────────────────────────────────────────────────────┐    │
│  │                     API Layer                               │    │
│  │   ┌────────────┐  ┌─────────────┐  ┌────────────────────┐  │    │
│  │   │  authApi   │  │ projectsApi │  │    tasksApi        │  │    │
│  │   └────────────┘  └─────────────┘  └────────────────────┘  │    │
│  │              ↓ all authenticated calls go through ↓         │    │
│  │   ┌─────────────────────────────────────────────────────┐   │    │
│  │   │          requestWithRefresh.js                      │   │    │
│  │   │   (auto-refresh on 401/403, race-condition guard)   │   │    │
│  │   └──────────────────────┬──────────────────────────────┘   │    │
│  │                          │                                  │    │
│  │   ┌──────────────────────▼──────────────────────────────┐   │    │
│  │   │             tokenStore.js                           │   │    │
│  │   │     (in-memory + localStorage, synchronous)         │   │    │
│  │   └─────────────────────────────────────────────────────┘   │    │
│  └─────────────────────────────────────────────────────────────┘    │
│                         │                                           │
└─────────────────────────┼───────────────────────────────────────────┘
                          │ HTTP (via Vite proxy)
          ┌───────────────┼──────────────────────┐
          ▼               ▼                      ▼
  Auth Service (8081)  Task Service (8082)    (same proxy)
  /api/auth/*          /api/projects/*
  /api/users/*         /api/tasks/*
```

### 2.2 Data Flow Principle

```
User Action → React Component → dispatch(thunk) → API call → Redux State → Re-render
```

No component directly calls `fetch`. All side effects (network, localStorage) happen inside:
1. `createAsyncThunk` in slices → dispatched as Redux actions
2. API modules (`authApi`, `projectsApi`, `tasksApi`) → call `authenticatedRequest`
3. `requestWithRefresh.js` → manages the actual HTTP + refresh logic
4. `tokenStore.js` → the synchronous token read/write layer

---

## 3. Low-Level Design (LLD)

### 3.1 File Structure

```
frontend/src/
├── main.jsx                        ← React entry point: DOM mount, Redux Provider
├── App.jsx                         ← Routes, Ant Design ConfigProvider theme
├── index.css                       ← Minimal global reset
│
├── api/
│   ├── tokenStore.js               ← Synchronous token registry (in-memory + localStorage)
│   ├── requestWithRefresh.js       ← Authenticated fetch() with auto-refresh
│   ├── authApi.js                  ← Auth/user endpoint calls
│   ├── projectsApi.js              ← Project + member endpoint calls
│   └── tasksApi.js                 ← Task + comment + audit endpoint calls
│
├── store/
│   ├── index.js                    ← configureStore() combining all reducers
│   ├── hooks.js                    ← Typed useAppDispatch / useAppSelector
│   └── slices/
│       ├── authSlice.js            ← login/register/logout/refresh/users state
│       ├── projectsSlice.js        ← projects list + members state
│       └── tasksSlice.js           ← tasks list + auditLog state
│
├── components/
│   ├── Layout.jsx                  ← Ant Design Layout with Sider + Header
│   ├── KanbanBoard.jsx             ← @dnd-kit drag-drop columns
│   └── TaskTicketDrawer.jsx        ← Jira-style right-panel for task details
│
└── pages/
    ├── Login.jsx                   ← Login form page
    ├── Register.jsx                ← Registration form page
    └── ProjectTasks.jsx            ← Main project page (Board/List + Members tabs)
    └── Dashboard.jsx               ← Project grid cards page
```

### 3.2 Component Tree (Rendered)

```
<Provider store={store}>                  ← Redux provider: all children can useSelector
  <BrowserRouter>                         ← Enables URL-based routing
    <ConfigProvider theme={...}>         ← Ant Design global theme (Jira blue)
      <App>
        <Routes>
          <Route path="/login">
            <PublicRoute>               ← Redirects to / if already logged in
              <Login />
            </PublicRoute>
          </Route>

          <Route path="/register">
            <PublicRoute>
              <Register />
            </PublicRoute>
          </Route>

          <Route path="/" element={<PrivateRoute />}>   ← Redirects to /login if no token
            <AppLayout>
              <Sider>...</Sider>                         ← Fixed nav sidebar
              <Header>...</Header>                       ← User avatar + dropdown
              <Content>
                <Outlet />                               ← Renders child routes here
              </Content>
            </AppLayout>
          </Route>

          <Route path="/" element={<Dashboard />} />
          <Route path="/projects/:projectId" element={<ProjectTasks />} />
        </Routes>
      </App>
    </ConfigProvider>
  </BrowserRouter>
</Provider>
```

---

## 4. Redux Architecture — State Management Deep Dive

### 4.1 Why Redux Toolkit (RTK)?

Without Redux, component state would be scattered across many `useState()` calls. Consider:
- Dashboard needs the user's name (from auth)
- KanbanBoard needs tasks + all users (to show assignee avatars)
- TaskTicketDrawer needs the audit log + current user
- Layout needs the logged-in user for the avatar

Without a global store, you'd need to pass these as props through many component levels ("prop drilling") or re-fetch from the API in every component. RTK solves this with a single source of truth.

**Redux Toolkit vs plain Redux:**
- Eliminates boilerplate (no manual action creators, no switch statements)
- `createSlice` auto-generates action creators and action type strings
- `createAsyncThunk` handles pending/fulfilled/rejected lifecycle automatically
- Uses Immer internally — you write "mutating" state in reducers, it produces immutable updates

### 4.2 Store Structure

```javascript
// store/index.js
const store = configureStore({
  reducer: {
    auth:     authReducer,      // authSlice state
    projects: projectsReducer,  // projectsSlice state
    tasks:    tasksReducer,     // tasksSlice state
  },
})
```

**Full Store Shape:**
```javascript
{
  auth: {
    user:         { id: 1, name: "Alice", email: "alice@example.com" },
    accessToken:  "eyJhbGci...",
    refreshToken: "eyJhbGci...",
    expiresIn:    900,
    users:        [{ id: 1 }, { id: 2 }, ...],  // all registered users
    loading:      false,
    error:        null,
  },
  projects: {
    items:    [{ id: 3, name: "Team Alpha", ... }],
    members:  [{ userId: 1, role: "OWNER", joinedAt: "..." }],
    loading:  false,
    error:    null,
  },
  tasks: {
    items:    [{ id: 42, title: "Fix login", status: "TODO", comments: [...] }],
    auditLog: [{ assigneeId: 7, assignedById: 1, assignedAt: "...", unassignedAt: null }],
    loading:  false,
    error:    null,
  }
}
```

### 4.3 `authSlice` — Detailed Walkthrough

**Initial State Bootstrap:**
```javascript
const initialState = {
  user:         getStored('user'),         // from localStorage (parsed JSON)
  accessToken:  getAccessToken(),          // from tokenStore (in-memory / localStorage)
  refreshToken: getRefreshToken(),         // from tokenStore
  expiresIn:    getStored('expiresIn'),
  users:        [],
  loading:      false,
  error:        null,
}
```

On app load, state is hydrated from `localStorage` so users stay logged in across page refreshes.

**`applyAuth` — The Common Handler:**
```javascript
const applyAuth = (state, action) => {
  const p = action.payload   // { accessToken, refreshToken, expiresIn, user }

  // STEP 1: Synchronous write to tokenStore FIRST
  // The network layer reads from tokenStore, not Redux.
  // Doing this first ensures that any parallel fetch() that was waiting
  // for refresh to complete can immediately read the new token.
  setTokens(p.accessToken, p.refreshToken)

  // STEP 2: Persist non-token fields to localStorage
  if (p.expiresIn != null) localStorage.setItem('expiresIn', JSON.stringify(p.expiresIn))
  if (p.user)              localStorage.setItem('user', JSON.stringify(p.user))

  // STEP 3: Mirror into Redux state (for React components to read via useSelector)
  state.accessToken  = p.accessToken
  state.refreshToken = p.refreshToken
  state.expiresIn    = p.expiresIn
  state.user         = p.user
  state.error        = null
  state.loading      = false
}
```

This function is registered for `login.fulfilled`, `register.fulfilled`, and `refresh.fulfilled` — they all receive the same payload shape.

**Thunks:**
```javascript
export const login = createAsyncThunk(
  'auth/login',
  async (params) => authApi.login(params.email, params.password)
  // If authApi.login() throws, RTK catches it and dispatches login.rejected
  // If it resolves, RTK dispatches login.fulfilled with the resolved value as payload
)

export const logout = createAsyncThunk('auth/logout', async () => {})
// Simple: just dispatch the action, reducer handles state clearing
```

**Usage in a component:**
```javascript
const dispatch = useAppDispatch()
const { loading, error } = useAppSelector((state) => state.auth)

const handleLogin = async () => {
  const result = await dispatch(login({ email, password }))
  if (login.fulfilled.match(result)) {
    navigate('/')     // success → go to dashboard
  }
}
```

### 4.4 `projectsSlice` — Member Management

```javascript
// Thunk: add member and immediately re-fetch the fresh members list
export const addMember = createAsyncThunk('projects/addMember', async (params) => {
  await projectsApi.addMember(params.projectId, params.userId)   // Step 1: add
  return projectsApi.listMembers(params.projectId)               // Step 2: fetch fresh list
  // Returns the fresh list as the action payload
})

// Reducer: replace members with the fresh list returned by the thunk
.addCase(addMember.fulfilled, (state, action) => {
  state.members = action.payload   // fresh list from the API
})

// Remove member: optimistic local state update (no re-fetch needed)
export const removeMember = createAsyncThunk('projects/removeMember', async (params) => {
  await projectsApi.removeMember(params.projectId, params.userId)
  return params.userId   // return the removed userId as payload
})
.addCase(removeMember.fulfilled, (state, action) => {
  state.members = state.members.filter((m) => m.userId !== action.payload)
})
```

### 4.5 `tasksSlice` — Optimistic Updates

```javascript
// After creating a task, insert at front of list (newest first)
.addCase(createTask.fulfilled, (state, action) => {
  state.items.unshift(action.payload)
})

// After updating, replace in-place by id
.addCase(updateTask.fulfilled, (state, action) => {
  const i = state.items.findIndex((t) => t.id === action.payload.id)
  if (i >= 0) state.items[i] = action.payload
})

// After adding a comment, find the parent task and prepend the comment
.addCase(addComment.fulfilled, (state, action) => {
  const task = state.items.find((t) => t.id === action.payload.taskId)
  if (task) {
    if (!task.comments) task.comments = []
    task.comments.unshift(action.payload)
  }
})
```

Because Immer wraps the reducer, you can write `state.items[i] = action.payload` as if mutating — Immer produces an immutable deep clone under the hood.

### 4.6 Typed Hooks

```javascript
// store/hooks.js
import { useDispatch, useSelector } from 'react-redux'

export const useAppDispatch = () => useDispatch()
export const useAppSelector = useSelector
```

Using these instead of raw `useDispatch`/`useSelector` allows the dispatch/state types to flow through correctly if TypeScript is adopted in the future.

---

## 5. Token Management — The Central Token Store

### 5.1 The Problem It Solves

When an access token expires:
1. Multiple in-flight requests all receive 401
2. All of them try to refresh simultaneously
3. Without coordination: 5 refresh calls → only the first succeeds, others fail with "token not found" (because refresh token rotation consumed it)
4. Also: Redux state update is asynchronous — after `dispatch(refresh(...))` resolves, the new token may not yet be visible via `store.getState().auth.accessToken`

### 5.2 `tokenStore.js` Design

```javascript
// Pure JavaScript module — no React, no Redux, no circular imports

let _accessToken  = localStorage.getItem('accessToken')  || null
let _refreshToken = localStorage.getItem('refreshToken') || null

export function getAccessToken()  { return _accessToken }
export function getRefreshToken() { return _refreshToken }
export function isAuthenticated() { return Boolean(_accessToken) }

export function setTokens(accessToken, refreshToken) {
  _accessToken  = accessToken
  _refreshToken = refreshToken

  // Sync to localStorage for persistence
  if (accessToken)  localStorage.setItem('accessToken',  accessToken)
  else              localStorage.removeItem('accessToken')

  if (refreshToken) localStorage.setItem('refreshToken', refreshToken)
  else              localStorage.removeItem('refreshToken')
}

export function clearTokens() { setTokens(null, null) }
```

**Why plain variables?** `let _accessToken = ...` is synchronous. After `setTokens(newAT, newRT)` returns, `getAccessToken()` immediately returns `newAT`. There is zero delay.

**By contrast, Redux:**
```javascript
store.dispatch(refresh(rt))           // dispatches async action
// ... some microseconds/milliseconds later ...
store.getState().auth.accessToken     // only NOW reflects the new token
```

### 5.3 Who Writes to tokenStore?

```
Login Success:     authSlice.login.fulfilled  → applyAuth() → setTokens()
Register Success:  authSlice.register.fulfilled → applyAuth() → setTokens()
Refresh Success:   authSlice.refresh.fulfilled → applyAuth() → setTokens()
Logout:            authSlice.logout.fulfilled  → clearTokens()
Refresh Fail:      authSlice.refresh.rejected  → clearTokens()
```

### 5.4 Who Reads from tokenStore?

```
requestWithRefresh.js:
  let token = getAccessToken()             // before every authenticated fetch
  token = getAccessToken()                 // after successful refresh (fresh token)

authSlice.js (initialState only):
  accessToken: getAccessToken()            // hydrate Redux from tokenStore on app load
```

Redux state mirrors tokenStore for React components to read via `useSelector`. The network layer reads from tokenStore directly — never from Redux.

---

## 6. Authenticated Request Layer

### 6.1 `requestWithRefresh.js` Architecture

```javascript
// Singleton promise — shared across ALL concurrent requests
let refreshingPromise = null

export async function authenticatedRequest(url, options = {}) {
  // 1. Get token from synchronous store
  let token = getAccessToken()
  if (!token) { redirectToLogin(); throw new Error('Not authenticated') }

  // 2. Make the request
  let res = await doFetch(url, options, token)

  // 3. If unauthorized, attempt refresh
  if (res.status === 401 || res.status === 403) {
    const refreshed = await attemptRefresh()
    if (!refreshed) { redirectToLogin(); throw new Error('Session expired') }

    // 4. Get the new token (synchronous — tokenStore was just updated)
    token = getAccessToken()
    res = await doFetch(url, options, token)   // retry with new token
  }

  // 5. Handle other HTTP errors
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    let errMsg = `Request failed (${res.status})`
    try {
      const j = JSON.parse(errText)
      errMsg = j.message || j.error || errMsg
    } catch {}
    throw new Error(errMsg)   // caught by createAsyncThunk as rejected
  }

  // 6. Parse response
  if (res.status === 204) return undefined
  const text = await res.text()
  if (!text || !text.trim()) return undefined
  return JSON.parse(text)
}
```

### 6.2 `attemptRefresh()` — Race Condition Guard

```javascript
async function attemptRefresh() {
  // If another refresh is already running, wait for it
  if (refreshingPromise) {
    await refreshingPromise
    return Boolean(getAccessToken())  // did the other refresh succeed?
  }

  const currentRefreshToken = getRefreshToken()
  if (!currentRefreshToken) return false

  // Lazy imports to avoid circular module dependencies
  const { store }           = await import('../store')
  const { refresh, logout } = await import('../store/slices/authSlice')

  // Create a promise that all concurrent callers will await
  let resolveRefreshing
  refreshingPromise = new Promise((r) => { resolveRefreshing = r })

  try {
    const result = await store.dispatch(refresh(currentRefreshToken))

    if (refresh.rejected.match(result)) {
      await store.dispatch(logout())
      return false
    }
    // refresh.fulfilled fired → applyAuth → setTokens() called synchronously
    // getAccessToken() NOW returns the new token
    return Boolean(getAccessToken())
  } catch {
    await store.dispatch(logout())
    return false
  } finally {
    // Whether success or failure, unlock all waiting callers
    refreshingPromise = null
    resolveRefreshing()
  }
}
```

**Race condition scenario handled:**

```
Time 0: 5 concurrent requests (R1, R2, R3, R4, R5) all fail with 401

R1: refreshingPromise === null → creates new Promise → starts refresh
R2: refreshingPromise !== null → awaits it
R3: refreshingPromise !== null → awaits it
R4: refreshingPromise !== null → awaits it
R5: refreshingPromise !== null → awaits it

Time 1: Refresh API call completes
   → applyAuth() → setTokens(newAT, newRT) [SYNCHRONOUS]
   → refreshingPromise resolved
   → R2-R5 all wake up: Boolean(getAccessToken()) = true ✓

R1: token = getAccessToken() → newAT → retry R1 ✓
R2: token = getAccessToken() → newAT → retry R2 ✓
R3: token = getAccessToken() → newAT → retry R3 ✓
R4: token = getAccessToken() → newAT → retry R4 ✓
R5: token = getAccessToken() → newAT → retry R5 ✓

Result: ONE refresh call, ALL five requests succeed with the new token
```

### 6.3 `doFetch()` Helper

```javascript
function doFetch(url, options, token) {
  return fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),   // allow callers to override headers
    },
  })
}
```

Every authenticated request automatically gets the `Authorization: Bearer` header — API modules never need to set it manually.

---

## 7. Kanban Board — Drag-and-Drop Deep Dive

### 7.1 Library: `@dnd-kit`

`@dnd-kit` is a modern, accessible, and performant drag-and-drop library for React. It is:
- **Pointer-agnostic**: works with mouse, touch, and keyboard
- **Virtual DOM friendly**: uses React refs and CSS transforms, not real DOM mutations
- **Modular**: `@dnd-kit/core` for core DnD, `@dnd-kit/sortable` for ordered lists, `@dnd-kit/utilities` for CSS helpers

### 7.2 Key Concepts

#### DndContext
The root provider that tracks drag state globally:
```jsx
<DndContext
  sensors={sensors}                    // input devices that detect drag
  collisionDetection={closestCenter}  // algorithm to find which droppable is "under" the dragged item
  onDragEnd={handleDragEnd}           // fires when user releases the drag
>
  {/* All draggable and droppable elements must be inside this */}
</DndContext>
```

#### Sensors
```javascript
const sensors = useSensors(
  useSensor(PointerSensor, {
    activationConstraint: { distance: 5 }
    // drag starts only after cursor moves 5px — prevents accidental drags on click
  })
)
```

Without `activationConstraint`, clicking a card would immediately start a drag. The 5px distance gives the user intent confirmation — only intentional drag motions start a drag operation.

#### Collision Detection: `closestCenter`

When dragging, dnd-kit needs to know which droppable zone the item is over. `closestCenter` computes the **geometric center** of each droppable rectangle and finds the one closest to the dragged item's current position.

```
Dragged card center: (350px, 280px)

Droppable zones:
  TODO column center:        (100px, 400px)  → distance = 354px
  IN_PROGRESS column center: (320px, 400px)  → distance = 125px  ← CLOSEST
  IN_REVIEW column center:   (550px, 400px)  → distance = 233px
  DONE column center:        (780px, 400px)  → distance = 465px

Result: card is "over" IN_PROGRESS column
```

#### useSortable (Task Cards)

```javascript
function TaskCard({ task, users, onClick }) {
  const {
    attributes,  // ARIA attributes for accessibility
    listeners,   // Event handlers (onPointerDown, etc.)
    setNodeRef,  // Ref callback to attach to the DOM element
    transform,   // { x, y, scaleX, scaleY } during drag
    transition,  // CSS transition for smooth animation
    isDragging,  // boolean: is THIS card currently being dragged?
  } = useSortable({ id: task.id })
```

**`transform` and CSS:**
```javascript
style={{
  transform: CSS.Transform.toString(transform),
  // While dragging: "translate3d(45px, -120px, 0)"
  // This moves the CARD visually without changing DOM structure
  // When dropped: transform = null, card snaps back to flow position
  transition,   // "transform 250ms ease" for smooth animation
  opacity: isDragging ? 0.5 : 1,  // ghost effect while dragging
}}
```

#### useDroppable (Columns)

```javascript
function DroppableColumn({ columnKey, ... }) {
  const { setNodeRef, isOver } = useDroppable({ id: columnKey })
  // isOver: true when a dragged item is hovering over this column

  return (
    <div
      ref={setNodeRef}  // register this div as a droppable zone
      style={{
        background: isOver ? '#ebecf0' : bg,  // visual feedback: column darkens on hover
      }}
    >
      ...
    </div>
  )
}
```

#### SortableContext

```jsx
<SortableContext
  items={tasks.map((t) => t.id)}           // IDs of all sortable items in this list
  strategy={verticalListSortingStrategy}   // layout hint: items flow vertically
>
  {tasks.map((task) => <TaskCard key={task.id} task={task} ... />)}
</SortableContext>
```

`verticalListSortingStrategy` tells the dnd-kit sortable algorithm how to compute placeholder positions during drag (it inserts a visual gap where the card would land).

### 7.3 `handleDragEnd` — The Status Change Logic

```javascript
const handleDragEnd = ({ active, over }) => {
  // active.id = task ID that was dragged
  // over.id   = ID of whatever is under the dragged item when released
  //             (could be a column ID like "TODO" or a task ID like 42)

  if (!over) return  // dropped outside any droppable zone — ignore

  const draggedTask = tasks.find((t) => t.id === active.id)
  if (!draggedTask) return

  // Determine which column the item was dropped into:
  // Case 1: dropped directly on a column (over.id = "DONE")
  // Case 2: dropped on a task card within a column (over.id = 7)
  //         → find which column task 7 lives in
  let targetColumn = null
  for (const col of COLUMNS) {
    if (col.key === over.id || tasksByColumn[col.key].some((t) => t.id === over.id)) {
      targetColumn = col.key
      break
    }
  }

  // Only trigger update if the status actually changed
  if (targetColumn && draggedTask.status !== targetColumn) {
    onStatusChange(draggedTask, targetColumn)   // calls dispatch(updateTask(...))
  }
}
```

### 7.4 Column Data Structure

```javascript
const COLUMNS = [
  { key: 'TODO',        label: 'To Do',       color: '#5e6c84', bg: '#f4f5f7' },
  { key: 'IN_PROGRESS', label: 'In Progress',  color: '#0052cc', bg: '#e9f0fb' },
  { key: 'IN_REVIEW',   label: 'In Review',    color: '#ff8b00', bg: '#fff8e6' },
  { key: 'DONE',        label: 'Done',         color: '#00875a', bg: '#e3fcef' },
]

// Computed before render: group tasks by status
const tasksByColumn = COLUMNS.reduce((acc, col) => {
  acc[col.key] = tasks.filter((t) => t.status === col.key)
  return acc
}, {})
// Result: { TODO: [...], IN_PROGRESS: [...], IN_REVIEW: [...], DONE: [...] }
```

### 7.5 Full Drag Flow (User Perspective)

```
1. User clicks on task card in TODO column and moves cursor 5px → drag starts
   (PointerSensor activationConstraint prevents accidental drags)

2. Card becomes semi-transparent (opacity: 0.5), a CSS transform lifts and follows cursor

3. As cursor enters DONE column, DONE column background changes to #ebecf0 (isOver: true)
   SortableContext shows a placeholder gap where the card would land

4. User releases cursor → onDragEnd fires

5. handleDragEnd:
   active.id = 42 (task), over.id = "DONE" (column)
   targetColumn = "DONE"
   task.status = "TODO" ≠ "DONE" → call onStatusChange(task, "DONE")

6. ProjectTasks.handleStatusChange:
   dispatch(updateTask({ id: 42, fields: { status: "DONE" } }))

7. tasksApi.update(42, { status: "DONE" }) → PUT /api/tasks/42

8. task-service updates DB, returns updated task

9. updateTask.fulfilled → state.items[i] = updatedTask (status = DONE)
   KanbanBoard re-renders: task now appears in DONE column
```

---

## 8. Component Architecture

### 8.1 `Layout.jsx` — The App Shell

```jsx
<AntLayout style={{ height: '100vh', overflow: 'hidden' }}>
  <Sider
    collapsible
    collapsed={collapsed}
    width={220}
    collapsedWidth={64}
    style={{ position: 'fixed', height: '100vh', left: 0 }}
  >
    <Menu items={[
      { key: '/', icon: <AppstoreOutlined />, label: 'Projects' },
    ]} />
  </Sider>

  <AntLayout style={{ marginLeft: collapsed ? 64 : 220 }}>
    <Header>
      <Button onClick={toggleCollapse} />
      <Dropdown menu={{ items: [{ key: 'logout', label: 'Sign out' }] }}>
        <Avatar>{user?.name?.charAt(0)}</Avatar>
      </Dropdown>
    </Header>
    <Content style={{ overflow: 'auto' }}>
      <Outlet />   {/* ← child page renders here */}
    </Content>
  </AntLayout>
</AntLayout>
```

`<Outlet />` is a React Router concept: it renders whatever route is currently active. The Layout defines the chrome (sidebar + header), and the child route fills the Content area.

### 8.2 `Dashboard.jsx` — Project Grid

```jsx
<Row gutter={[20, 20]}>
  {projects.map((project) => (
    <Col key={project.id} xs={24} sm={12} lg={8}>
      <Card
        hoverable
        onClick={() => navigate(`/projects/${project.id}`)}
        extra={<Dropdown menu={{ items: [Edit, Delete] }} />}
      >
        <Avatar style={{ background: color }}>
          {getInitials(project.name)}   // "Team Alpha" → "TA"
        </Avatar>
        <Text strong>{project.name}</Text>
        <Tag color="blue">OWNER</Tag>   // only shown if user is creator
      </Card>
    </Col>
  ))}
</Row>
```

Ant Design's `<Row gutter>` + `<Col xs sm lg>` implements a responsive 24-column grid. `xs=24` = full width on mobile, `sm=12` = 2 columns on tablet, `lg=8` = 3 columns on desktop.

### 8.3 `ProjectTasks.jsx` — The Main Page

This is the most complex component. Key responsibilities:
- **Data fetching on mount**: tasks + members + projects
- **State synchronization**: drawerTask kept in sync with tasks list (when a comment is added, the drawer task object updates)
- **View mode toggle**: Kanban board ↔ list table
- **Tab switching**: Tasks ↔ Members
- **Modal management**: create/edit task + add member

```javascript
useEffect(() => {
  if (!projects.length) dispatch(fetchProjects())
  dispatch(fetchTasks({ projectId }))
  dispatch(fetchMembers(Number(projectId)))
  return () => { dispatch(clearTasks()) }   // cleanup on unmount
}, [projectId, dispatch])

// Sync drawer task when Redux state updates (e.g. after addComment)
useEffect(() => {
  if (drawerTask) {
    const updated = tasks.find((t) => t.id === drawerTask.id)
    if (updated) setDrawerTask(updated)   // keep drawer in sync with Redux
  }
}, [tasks])
```

The second useEffect is critical: when `addComment.fulfilled` updates `state.tasks.items`, the drawer needs to re-render with the new comment. Since `drawerTask` is a local copy set at open-time, it must be re-synced from the Redux store.

### 8.4 `TaskTicketDrawer.jsx` — Jira-Style Panel

```jsx
<Drawer open={open} onClose={onClose} width={680}>
  {/* Header: TASK-42  [Edit] [Delete] */}
  {/* Title: big heading */}
  {/* Status badge + Priority badge */}
  {/* Description paragraph */}
  {/* Details grid: Status dropdown | Assignee dropdown | Reporter | Created date */}
  {/* Tab bar: Comments | Assignment History */}
  {/* Comments tab: TextArea + Send button + comment list */}
  {/* History tab: Ant Design Timeline of audit records */}
</Drawer>
```

**Inline status change (no modal):**
```jsx
<Select
  value={task.status}
  onChange={handleStatusChange}   // → dispatch(updateTask({ id, fields: { status } }))
  options={Object.entries(STATUS_LABELS).map(([k, v]) => ({ value: k, label: v }))}
/>
```

**Assignment History — Ant Design Timeline:**
```jsx
<Timeline
  items={auditLog.map((entry) => ({
    color: entry.unassignedAt ? '#5e6c84' : '#0052cc',  // grey if past, blue if current
    children: (
      <div>
        <Text>{assigneeName} assigned by {assignedByName}</Text>
        <Text type="secondary">
          {formatDate(entry.assignedAt)}
          {entry.unassignedAt
            ? ` → unassigned ${formatDate(entry.unassignedAt)}`
            : ' (current)'}
        </Text>
      </div>
    )
  }))}
/>
```

---

## 9. Routing & Navigation

### 9.1 Route Configuration

```jsx
// App.jsx
function PrivateRoute() {
  const token = useAppSelector(selectToken)
  return token ? <AppLayout /> : <Navigate to="/login" replace />
}

function PublicRoute({ children }) {
  const token = useAppSelector(selectToken)
  return token ? <Navigate to="/" replace /> : children
}

<Routes>
  <Route path="/login"    element={<PublicRoute><Login /></PublicRoute>} />
  <Route path="/register" element={<PublicRoute><Register /></PublicRoute>} />
  <Route element={<PrivateRoute />}>
    <Route index element={<Dashboard />} />
    <Route path="/projects/:projectId" element={<ProjectTasks />} />
  </Route>
</Routes>
```

**`PrivateRoute`** reads the access token from Redux state. If null, redirects to `/login`. This runs on every render, so logging out (which clears the token) immediately redirects.

**`PublicRoute`** is the inverse — if already logged in, redirects to `/` to prevent visiting the login page when authenticated.

### 9.2 React Router DOM v6 Concepts Used

| Concept | Used For |
|---|---|
| `<BrowserRouter>` | HTML5 History API routing |
| `<Routes>` / `<Route>` | Route matching tree |
| `<Navigate>` | Programmatic redirect in JSX |
| `<Outlet>` | Render matched child route in layout |
| `useParams()` | Read `:projectId` from URL |
| `useNavigate()` | Programmatic navigation (`navigate('/')`) |
| Nested routes | Layout wraps all protected routes |

---

## 10. API Layer Design

### 10.1 Layered API Architecture

```
Component
    ↓ dispatch(createTask({ projectId, title, ... }))
createAsyncThunk
    ↓ calls tasksApi.create(...)
tasksApi
    ↓ calls authenticatedRequest('/api/projects/3/tasks', { method:'POST', body:... })
requestWithRefresh
    ↓ reads token from tokenStore
    ↓ calls fetch()
    ↓ handles 401/403 → refresh → retry
    ↓ returns parsed JSON or throws Error
Vite proxy
    ↓ /api/projects → http://localhost:8082/api/projects
Task Service
```

### 10.2 `tasksApi` Design

```javascript
export const tasksApi = {
  // List tasks with optional filters
  async list(projectId, status, priority) {
    const params = new URLSearchParams()
    if (status)   params.set('status', status)
    if (priority) params.set('priority', priority)
    const q = params.toString()
    return authenticatedRequest(`/api/projects/${projectId}/tasks${q ? `?${q}` : ''}`)
  },

  // Update task (partial update — only include fields you want to change)
  async update(id, fields) {
    return authenticatedRequest(`/api/tasks/${id}`, {
      method: 'PUT',
      body: JSON.stringify(fields),   // { status: "DONE" } or { assigneeId: 7 } or { unassign: true }
    })
  },

  // Explicit unassign helper
  async unassign(id) {
    return authenticatedRequest(`/api/tasks/${id}`, {
      method: 'PUT',
      body: JSON.stringify({ unassign: true }),
    })
  },

  async getAuditLog(taskId) {
    return authenticatedRequest(`/api/tasks/${taskId}/audit`)
  },
}
```

### 10.3 `authApi` — Mixed Public/Authenticated

```javascript
// Helper for public endpoints (no token needed)
async function publicRequest(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    let msg = `Request failed (${res.status})`
    try { const j = JSON.parse(text); msg = j.message || j.error || msg } catch {}
    throw new Error(msg)
  }
  const text = await res.text()
  if (!text || !text.trim()) return undefined
  return JSON.parse(text)
}

export const authApi = {
  login:    (email, pass) => publicRequest('/api/auth/login',    { method: 'POST', body: JSON.stringify({ email, password: pass }) }),
  register: (name, email, pass) => publicRequest('/api/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password: pass }) }),
  refresh:  (rt) => publicRequest('/api/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken: rt }) }),

  // Protected: needs authenticatedRequest
  async getMe() {
    const { authenticatedRequest } = await import('./requestWithRefresh')
    return authenticatedRequest('/api/users/me')
  },
  async getUsers() {
    const { authenticatedRequest } = await import('./requestWithRefresh')
    return authenticatedRequest('/api/users')
  },
}
```

Login, register, and refresh use `publicRequest` (no Authorization header needed). `getMe` and `getUsers` use `authenticatedRequest` (need a valid token).

The `await import('./requestWithRefresh')` is a lazy import to prevent circular dependency: `requestWithRefresh` → `authSlice` → `authApi` → `requestWithRefresh`.

---

## 11. Build Tool & Dev Proxy (Vite)

### 11.1 What Vite Does

Vite is a next-generation build tool that:
- **Dev mode**: uses native ES modules (no bundling!) — instant hot module replacement (HMR)
- **Production build**: uses Rollup for optimal chunk splitting and tree-shaking
- **Plugin system**: `@vitejs/plugin-react` adds JSX transform + Fast Refresh

### 11.2 Dev Proxy Configuration

```javascript
// vite.config.js
server: {
  port: 3000,
  proxy: {
    '/api/auth':     { target: 'http://localhost:8081', changeOrigin: true },
    '/api/users':    { target: 'http://localhost:8081', changeOrigin: true },
    '/api/projects': { target: 'http://localhost:8082', changeOrigin: true },
    '/api/tasks':    { target: 'http://localhost:8082', changeOrigin: true },
  }
}
```

**How it works:**
```
Browser fetch('/api/auth/login')
  → Vite proxy intercepts (because path starts with /api/auth)
  → Rewrites request to: http://localhost:8081/api/auth/login
  → Forwards response back to browser

Browser sees response as if it came from localhost:3000
  → No CORS issue (same origin from browser's perspective)
  → Backend's CORS settings not needed during development
```

Without the proxy, the browser would see the request going to `localhost:8081` (different origin from `localhost:3000`), and CORS would block it unless the backend explicitly allowed it. The proxy makes all API calls appear same-origin.

### 11.3 `main.jsx` — App Bootstrap

```javascript
import React from 'react'
import ReactDOM from 'react-dom/client'
import { Provider } from 'react-redux'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { store } from './store'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Provider store={store}>    {/* Redux store available to ALL children */}
      <BrowserRouter>           {/* HTML5 History API router */}
        <App />
      </BrowserRouter>
    </Provider>
  </React.StrictMode>
)
```

`React.StrictMode` renders components twice in development to detect side effects and deprecated API usage. Has no effect in production.

---

## 12. UI Library — Ant Design

### 12.1 Why Ant Design?

Ant Design (antd) is an enterprise-grade React component library with:
- 60+ production-ready components
- Built-in accessibility (ARIA)
- Consistent design system (tokens, spacing, typography)
- Jira-like aesthetic with proper blue primary colors
- `ConfigProvider` for global theme customization

### 12.2 Global Theme Configuration

```javascript
// App.jsx
<ConfigProvider
  theme={{
    token: {
      colorPrimary: '#0052cc',   // Jira blue
      borderRadius: 6,
      colorBgContainer: '#ffffff',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, ...',
    },
  }}
>
```

Every Ant Design component (Button, Tag, Select, etc.) inherits `colorPrimary: '#0052cc'`. One change propagates everywhere.

### 12.3 Key Components Used

| Component | Used For |
|---|---|
| `Layout, Sider, Header, Content` | App shell with fixed sidebar |
| `Menu` | Sidebar navigation with icons |
| `Card` | Project cards on Dashboard |
| `Row, Col` | Responsive grid for project cards |
| `Table` | List view of tasks |
| `Tabs` | Tasks / Members tab switching |
| `Drawer` | Task ticket right-side panel |
| `Modal` | Create/edit task and add member forms |
| `Form, Form.Item` | Form validation and layout |
| `Input, Input.TextArea` | Text inputs with validation |
| `Select` | Status, priority, assignee dropdowns |
| `Tag` | Status badges, priority badges, role badges |
| `Avatar` | User initials avatars |
| `Timeline` | Assignment history display |
| `Badge` | Task count on tabs |
| `Tooltip` | Hover text on assignee avatars |
| `Popconfirm` | "Are you sure?" before delete |
| `Breadcrumb` | "Projects > Team Alpha" navigation trail |
| `Empty` | Empty state with image |
| `Spin` | Loading spinner |
| `message` | Toast notifications (success/error) |
| `Dropdown` | User menu + project action menu |
| `Space` | Spacing helper between inline elements |
| `Typography (Title, Text, Paragraph)` | Consistent text sizing and color |

### 12.4 Ant Design Form Validation

```jsx
<Form form={taskForm} layout="vertical">
  <Form.Item
    name="title"
    label="Title"
    rules={[{ required: true, message: 'Title is required' }]}
  >
    <Input placeholder="Task title" maxLength={300} />
  </Form.Item>
</Form>

// On submit:
const values = await taskForm.validateFields()
// If validation fails → throws, modal stays open with error messages
// If validation passes → values = { title: "...", status: "TODO", ... }
```

Ant Design Form connects inputs to form state via `name` prop. `validateFields()` runs all rules and either resolves with clean values or throws, making form handling declarative.

---

## 13. Key User Flows — End to End

### 13.1 Login Flow

```
User opens app → PrivateRoute checks token → null → navigate('/login')
Login page renders

User types email + password → clicks "Sign In"
→ dispatch(login({ email, password }))
→ authApi.login() → publicRequest POST /api/auth/login
→ auth-service validates → returns { accessToken, refreshToken, user }
→ login.fulfilled → applyAuth():
     setTokens(AT, RT)   [tokenStore updated synchronously]
     localStorage updated
     Redux state updated
→ PrivateRoute now sees token → renders AppLayout
→ App.jsx useEffect: dispatch(fetchUsers()) to load all users for assignee dropdowns
→ Dashboard renders, dispatch(fetchProjects())
→ Project grid appears
```

### 13.2 Task Filtering Flow

```
User selects "IN_PROGRESS" in Status filter dropdown:
→ setStatusFilter("IN_PROGRESS")
→ filteredTasks = tasks.filter(t => t.status === "IN_PROGRESS")
→ KanbanBoard re-renders: only IN_PROGRESS tasks visible in all columns
   (TODO and IN_REVIEW columns show empty)
→ User clears filter: setStatusFilter(null)
→ All tasks visible again
```

Note: filtering is client-side on the loaded tasks. For very large datasets, server-side filtering (passing `?status=` query param) is also supported by the API.

### 13.3 Commenting Flow

```
User types in comment box → Ctrl+Enter → handleComment()
→ dispatch(addComment({ taskId: 42, content: "Looking good!" }))
→ tasksApi.addComment(42, content) → POST /api/tasks/42/comments
→ task-service validates membership → saves comment → returns CommentDto
→ addComment.fulfilled →
    state.tasks.items[i].comments.unshift(payload)  [comment prepended to task]
→ TaskTicketDrawer: drawerTask re-synced from tasks list (second useEffect)
→ New comment appears at top of comments list without any page reload
```

### 13.4 Token Refresh Transparency

```
Access token expires after 15 minutes.

User clicks something → dispatch(fetchTasks(...))
→ authenticatedRequest('/api/projects/3/tasks')
→ AT is expired → task-service returns 401

requestWithRefresh.js:
→ res.status === 401 → attemptRefresh()
→ dispatch(refresh(RT)) → POST /api/auth/refresh
→ auth-service validates RT → returns new { AT2, RT2 }
→ refresh.fulfilled → applyAuth() → setTokens(AT2, RT2) [synchronous]
→ attemptRefresh returns true
→ token = getAccessToken() → AT2
→ retry GET /api/projects/3/tasks with AT2 → 200 OK
→ fetchTasks.fulfilled → state.tasks.items = tasks

User sees: tasks load normally, completely transparent refresh
```

---

## 14. Design Patterns Used

### 14.1 Flux Architecture (Redux)

The frontend follows the **Flux** unidirectional data flow:
```
Action → Reducer → Store → View → Action → ...
```
Data never flows backwards. Components can only change state by dispatching actions. This makes data flow predictable and debuggable.

### 14.2 Container / Presentational Pattern

- **Container components** (ProjectTasks, Dashboard): connect to Redux, dispatch actions, manage side effects
- **Presentational components** (KanbanBoard, TaskTicketDrawer): receive props, render UI, emit callbacks

KanbanBoard receives `tasks`, `users`, `onStatusChange`, `onTaskClick` as props. It knows nothing about Redux — it just renders and calls callbacks.

### 14.3 Optimistic Updates

After `addComment.fulfilled`, the comment is inserted into Redux state immediately — before the user manually refreshes. The UI feels instant because the source of truth for rendering is the Redux store, not the raw API response.

### 14.4 Lazy Import (Circular Dependency Resolution)

```javascript
// Inside requestWithRefresh.js, INSIDE the function (not at top level):
const { store } = await import('../store')
const { refresh, logout } = await import('../store/slices/authSlice')
```

This breaks the circular dependency chain:
```
requestWithRefresh → authSlice → authApi → requestWithRefresh  ← CIRCULAR

With lazy import (at call time, not module load time):
Module load: requestWithRefresh.js loaded (import('./store') not executed yet)
Module load: authSlice.js loaded (imports authApi.js)
Module load: authApi.js loaded (imports requestWithRefresh.js ← already loaded ✓)
Call time:   attemptRefresh() → await import('../store') ← NOW it resolves ✓
```

### 14.5 Singleton Promise Pattern (Race Condition Guard)

```javascript
let refreshingPromise = null

// Only ONE refresh in flight at a time, all callers wait on the same promise
if (refreshingPromise) {
  await refreshingPromise
  return Boolean(getAccessToken())
}
```

This is a **Singleton pattern** applied to an async operation. The `refreshingPromise` variable acts as a lock.

### 14.6 Module Pattern (tokenStore.js)

`tokenStore.js` is a pure JavaScript module that encapsulates private state (`_accessToken`, `_refreshToken`) and exposes only controlled accessors:

```javascript
// Private state (not exported)
let _accessToken = ...
let _refreshToken = ...

// Controlled interface
export function getAccessToken() { return _accessToken }
export function setTokens(at, rt) { _accessToken = at; _refreshToken = rt; ... }
```

This is the **Module Pattern** — private data, public interface, no classes needed.

### 14.7 Observer Pattern (React + Redux)

`useSelector` subscribes a component to Redux store changes. When the store updates, React re-renders only components whose selected data changed. This is the **Observer Pattern** built into the framework.

```javascript
const tasks = useAppSelector((s) => s.tasks.items)
// This component "observes" s.tasks.items
// Any change to tasks.items → this component re-renders
// Changes to s.auth or s.projects → this component does NOT re-render
```

---

*End of Frontend Technical Document*
