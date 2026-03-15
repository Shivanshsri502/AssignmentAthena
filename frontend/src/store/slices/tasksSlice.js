/**
 * tasksSlice.js — Redux slice for the task LIST on the project board page.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHAT LIVES IN REDUX vs LOCAL STATE
 * ─────────────────────────────────────────────────────────────────────────────
 * Redux (this slice):
 *   • Task list for the current project board (paginated)
 *   • Pagination metadata (totalElements, totalPages, current page)
 *
 * Local state (useState inside TaskDetailPage):
 *   • The single task being viewed
 *   • Its paginated comments
 *   • The audit log
 *
 * Why split it this way?
 *   The task detail page is a dedicated route with its own lifecycle.
 *   Putting its data in Redux would require thunks, extra state fields,
 *   and cleanup logic. Since only ONE component ever reads the detail data,
 *   local useState + useEffect is simpler and equally correct.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * SPRING PAGE RESPONSE SHAPE
 * ─────────────────────────────────────────────────────────────────────────────
 *   {
 *     content:       Task[],    ← the actual rows for this page
 *     totalElements: 42,        ← total matching tasks (for pagination UI)
 *     totalPages:    3,
 *     number:        0,         ← current page (0-indexed)
 *     size:          20
 *   }
 *
 * We store content in state.tasks.items and the metadata in state.tasks.pagination.
 */

import { createSlice, createAsyncThunk } from '@reduxjs/toolkit'
import { tasksApi } from '../../api/tasksApi'

// ── Initial State ─────────────────────────────────────────────────────────────
const initialState = {
  items: [],          // Task[] for the current page of the project board
  pagination: {
    page:          0,
    size:          20,
    totalElements: 0,
    totalPages:    0,
  },
  loading: false,
  error:   null,
}

// ── Async Thunks ──────────────────────────────────────────────────────────────

/**
 * Fetches a page of tasks for a project.
 *
 * dispatch(fetchTasks({ projectId: 1, page: 0, size: 20 }))
 *   → GET /api/projects/1/tasks?page=0&size=20
 *   → payload = { content: [], totalElements, totalPages, number, size }
 */
export const fetchTasks = createAsyncThunk(
  'tasks/fetch',
  async ({ projectId, status, priority, page = 0, size = 20 }) =>
    tasksApi.list(projectId, status, priority, page, size)
)

/** POST /api/projects/:projectId/tasks */
export const createTask = createAsyncThunk(
  'tasks/create',
  async (params) => tasksApi.create(
    params.projectId, params.title, params.description,
    params.status, params.priority, params.assigneeId
  )
)

/** PUT /api/tasks/:id */
export const updateTask = createAsyncThunk(
  'tasks/update',
  async (params) => tasksApi.update(params.id, params.fields)
)

/**
 * DELETE /api/tasks/:id
 * Returns the deleted id so the reducer can filter it out of state.items.
 */
export const deleteTask = createAsyncThunk(
  'tasks/delete',
  async (id) => {
    await tasksApi.delete(id)
    return id
  }
)

// ── Slice ─────────────────────────────────────────────────────────────────────

const tasksSlice = createSlice({
  name: 'tasks',
  initialState,

  reducers: {
    /**
     * clearTasks — called on unmount of the project board page (useEffect cleanup).
     * Prevents stale data from appearing for a split second when switching projects.
     */
    clearTasks: (state) => {
      state.items      = []
      state.pagination = initialState.pagination
    },
  },

  extraReducers: (builder) => {
    builder

      // ── fetchTasks ──────────────────────────────────────────────────────────
      .addCase(fetchTasks.pending,   (state) => { state.loading = true; state.error = null })
      .addCase(fetchTasks.rejected,  (state, action) => {
        state.loading = false
        state.error   = action.error.message || 'Failed to load tasks'
      })
      .addCase(fetchTasks.fulfilled, (state, action) => {
        state.loading = false
        // The backend returns a Spring Page — extract content and store metadata
        state.items            = action.payload.content
        state.pagination.page          = action.payload.number
        state.pagination.size          = action.payload.size
        state.pagination.totalElements = action.payload.totalElements
        state.pagination.totalPages    = action.payload.totalPages
      })

      // ── createTask ──────────────────────────────────────────────────────────
      // Add newly created task to the top of the current page.
      // Note: totalElements is now off by 1 — a full fetchTasks will correct it.
      .addCase(createTask.fulfilled, (state, action) => {
        state.items.unshift(action.payload)
        state.pagination.totalElements += 1
      })

      // ── updateTask ──────────────────────────────────────────────────────────
      // Swap the old task object with the updated one from the server.
      .addCase(updateTask.fulfilled, (state, action) => {
        const index = state.items.findIndex((t) => t.id === action.payload.id)
        if (index >= 0) state.items[index] = action.payload
      })

      // ── deleteTask ──────────────────────────────────────────────────────────
      // action.payload = the id returned by the thunk
      .addCase(deleteTask.fulfilled, (state, action) => {
        state.items = state.items.filter((t) => t.id !== action.payload)
        state.pagination.totalElements -= 1
      })
  },
})

// ── Exports ───────────────────────────────────────────────────────────────────
export const { clearTasks } = tasksSlice.actions

export const selectTaskLoading = (state) => state.tasks.loading
export const selectTaskError   = (state) => state.tasks.error

export default tasksSlice.reducer
