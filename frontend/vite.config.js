/**
 * Vite configuration for the React frontend.
 * The dev server runs on port 3000 and proxies API requests to the correct backend:
 * - Auth service (8081): /api/auth, /api/users
 * - Task service (8082): /api/projects, /api/tasks
 * This avoids CORS issues and lets the app call relative URLs like /api/auth/login.
 */
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/api/auth': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/users': { target: 'http://localhost:8081', changeOrigin: true },
      '/api/projects': { target: 'http://localhost:8082', changeOrigin: true },
      '/api/tasks': { target: 'http://localhost:8082', changeOrigin: true },
    },
  },
})
