/**
 * tasksApi.js — task, comment, and audit-log endpoints.
 *
 * Uses the authenticated `api` Axios instance from axiosInstance.js.
 * The response interceptor unwraps response.data so every function returns
 * the JSON payload directly.
 *
 * Paginated endpoints return a Spring Page object:
 *   { content: T[], totalElements, totalPages, number, size }
 */
import api from './axiosInstance'

export const tasksApi = {
  /**
   * GET /api/projects/:projectId/tasks?page=0&size=20[&status=...&priority=...]
   *
   * Returns a Spring Page object. The frontend reads:
   *   response.content        → Task[] for the current page
   *   response.totalElements  → total count (for Ant Design Pagination)
   *   response.number         → current page (0-indexed)
   *   response.size           → page size
   */
  async list(projectId, status, priority, page = 0, size = 20) {
    const params = { page, size }
    if (status)   params.status   = status
    if (priority) params.priority = priority
    return api.get(`/api/projects/${projectId}/tasks`, { params })
  },

  /** GET /api/tasks/:id  → single TaskDto (no embedded comments) */
  async get(id) {
    return api.get(`/api/tasks/${id}`)
  },

  /** POST /api/projects/:projectId/tasks  → TaskDto */
  async create(projectId, title, description, status, priority, assigneeId) {
    return api.post(`/api/projects/${projectId}/tasks`, {
      title,
      description:  description || null,
      status:       status   || 'TODO',
      priority:     priority || 'MEDIUM',
      assigneeId:   assigneeId ?? null,
    })
  },

  /** PUT /api/tasks/:id  → TaskDto (partial update) */
  async update(id, fields) {
    return api.put(`/api/tasks/${id}`, fields)
  },

  /** DELETE /api/tasks/:id */
  async delete(id) {
    return api.delete(`/api/tasks/${id}`)
  },

  /**
   * GET /api/tasks/:taskId/comments?page=0&size=10
   *
   * Returns a Spring Page of CommentDto, newest-first.
   */
  async listComments(taskId, page = 0, size = 10) {
    return api.get(`/api/tasks/${taskId}/comments`, { params: { page, size } })
  },

  /** POST /api/tasks/:taskId/comments  → CommentDto */
  async addComment(taskId, content) {
    return api.post(`/api/tasks/${taskId}/comments`, { content })
  },

  /** GET /api/tasks/:taskId/audit  → TaskAssignmentAuditDto[] */
  async getAuditLog(taskId) {
    return api.get(`/api/tasks/${taskId}/audit`)
  },
}
