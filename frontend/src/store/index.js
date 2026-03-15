/**
 * Redux Store — the single global state container for the entire app.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS REDUX?
 * ─────────────────────────────────────────────────────────────────────────────
 * Redux is a predictable state manager. Instead of each component keeping its
 * own local state (useState), you put shared data in ONE central object called
 * the "store". Any component can read from it or update it.
 *
 *   Component A ──dispatch(action)──► STORE ──selector──► Component B re-renders
 *
 * Rules:
 *   1. State is read-only. You never mutate it directly.
 *   2. Changes happen only through "actions" dispatched to "reducers".
 *   3. Reducers are pure functions: (currentState, action) → newState.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT IS REDUX TOOLKIT (RTK)?
 * ─────────────────────────────────────────────────────────────────────────────
 * Redux Toolkit is the official, modern way to write Redux. It removes all the
 * boilerplate of the old Redux (action types, action creators, switch-case
 * reducers) and gives you:
 *   • createSlice   — combines state + reducers + action creators in one place
 *   • createAsyncThunk — handles async operations (API calls) with
 *                        automatic pending/fulfilled/rejected actions
 *   • configureStore — sets up the store with good defaults (devtools, Immer)
 *   • Immer built-in — lets you write "mutating" code in reducers; RTK
 *                       converts it to safe immutable updates under the hood
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * GLOBAL STATE SHAPE
 * ─────────────────────────────────────────────────────────────────────────────
 *   {
 *     auth: {
 *       user:         { id, name, email } | null,
 *       accessToken:  string | null,
 *       refreshToken: string | null,
 *       users:        [ ...all users for assignee picker ],
 *       loading:      boolean,
 *       error:        string | null,
 *     },
 *     projects: {
 *       items:   [ ...Project objects ],
 *       members: [ ...ProjectMember objects for the current project ],
 *       loading: boolean,
 *       error:   string | null,
 *     },
 *     tasks: {
 *       items:    [ ...Task objects ],
 *       auditLog: [ ...TaskAssignmentAudit objects ],
 *       loading:  boolean,
 *       error:    string | null,
 *     },
 *   }
 */

import { configureStore } from '@reduxjs/toolkit'
import authReducer     from './slices/authSlice'
import projectsReducer from './slices/projectsSlice'
import tasksReducer    from './slices/tasksSlice'

/**
 * configureStore assembles the final store from separate "slices".
 *
 * The "reducer" map decides HOW the global state is divided.
 * Each key becomes a top-level key in the state tree:
 *   reducer.auth     → state.auth
 *   reducer.projects → state.projects
 *   reducer.tasks    → state.tasks
 *
 * configureStore automatically:
 *   • Enables Redux DevTools (install the browser extension to inspect state)
 *   • Wraps all reducers with Immer for safe "mutation-style" writes
 *   • Adds thunk middleware so dispatch() can handle async functions
 */
export const store = configureStore({
  reducer: {
    auth:     authReducer,
    projects: projectsReducer,
    tasks:    tasksReducer,
  },
})
