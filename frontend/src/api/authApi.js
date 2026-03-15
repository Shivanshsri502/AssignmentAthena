/**
 * authApi.js — authentication and user endpoints.
 *
 * login / register / refresh use publicAxios — a plain Axios instance with no
 * Authorization header and no retry interceptor. This is intentional:
 *   • login / register don't have a token yet
 *   • refresh must NOT go through the retry interceptor, because a 401 on
 *     /refresh would trigger another refresh → infinite loop
 *
 * getMe / getUsers use the authenticated `api` instance (with interceptors)
 * because they require a valid access token.
 */
import { publicAxios } from './axiosInstance'
import api from './axiosInstance'

export const authApi = {
  /** POST /api/auth/login  → { accessToken, refreshToken, user } */
  async login(email, password) {
    return publicAxios.post('/api/auth/login', { email, password })
  },

  /** POST /api/auth/register  → { accessToken, refreshToken, user } */
  async register(name, email, password) {
    return publicAxios.post('/api/auth/register', { name, email, password })
  },

  /**
   * POST /api/auth/refresh
   * Sends the refresh token in the request body.
   * Called by the Redux `refresh` thunk (and indirectly by attemptRefresh in
   * axiosInstance.js when the authenticated api returns 401/403).
   */
  async refresh(refreshToken) {
    return publicAxios.post('/api/auth/refresh', { refreshToken })
  },

  /** GET /api/users/me  → current logged-in user object */
  async getMe() {
    return api.get('/api/users/me')
  },

  /** GET /api/users  → array of all users (used in assignee pickers) */
  async getUsers() {
    return api.get('/api/users')
  },
}
