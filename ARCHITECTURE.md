# Task Management System — Architecture

This document describes the high-level architecture of the application: two backend microservices (Auth, Task), a React frontend, and shared PostgreSQL databases.

---

## 1. System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         React Frontend (Vite)                           │
│                    Port 3000 · Redux + Ant Design                       │
└────────────────────────────┬──────────────────────────────────────────┘
                              │
         ┌────────────────────┼────────────────────┐
         │                    │                    │
         ▼                    ▼                    │
┌─────────────────┐  ┌─────────────────┐         │
│  Auth Service   │  │  Task Service   │         │
│  Port 8081      │  │  Port 8082      │         │
│  Spring Boot    │  │  Spring Boot    │         │
└────────┬────────┘  └────────┬────────┘         │
         │                    │                    │
         ▼                    ▼                    │
┌─────────────────┐  ┌─────────────────┐         │
│  PostgreSQL     │  │  PostgreSQL     │         │
│  auth_db :5432  │  │  task_db :5433  │         │
└─────────────────┘  └─────────────────┘         │
         ▲                    ▲                    │
         └────────────────────┴────────────────────┘
                    Docker Compose
```

- **Auth Service:** User registration, login, JWT (access + refresh) issuance, token refresh, user directory. One database: `auth_db`.
- **Task Service:** Projects, project members, tasks, comments, assignment audit log. One database: `task_db`. Validates JWT with shared secret; no HTTP call to Auth at request time.
- **Frontend:** Single-page app. Login/Register call Auth; all other API calls go to Task Service with `Authorization: Bearer <accessToken>`. Token refresh is handled by Axios interceptor when response is 401/403.

---

## 2. Technology Stack

| Layer        | Auth Service     | Task Service      | Frontend        |
|-------------|------------------|-------------------|-----------------|
| Runtime     | Java 17          | Java 17           | Node (Vite)     |
| Framework   | Spring Boot 3    | Spring Boot 3     | React 18        |
| Security    | Spring Security 6, JWT, BCrypt | Spring Security 6, JWT (validate only) | Axios, token in header |
| Data        | Spring Data JPA, PostgreSQL | Spring Data JPA, PostgreSQL | Redux Toolkit  |
| Build       | Gradle            | Gradle            | npm / Vite      |
| UI          | —                 | —                 | Ant Design      |

---

## 3. Data Flow

### 3.1 Authentication

1. User submits login (or register) to Auth Service.
2. Auth Service validates credentials, issues access + refresh JWT, stores refresh token hash in `auth_db`.
3. Frontend stores both tokens (e.g. in memory + localStorage); sends `Authorization: Bearer <accessToken>` on every request to both services.
4. When an API returns 401/403, frontend calls Auth `/api/auth/refresh` with refresh token, gets new tokens, retries the failed request.

### 3.2 Authorized API Calls

1. Frontend calls Task Service (e.g. GET /api/projects) with `Authorization: Bearer <accessToken>`.
2. Task Service validates JWT signature with same secret as Auth; extracts `userId` from `sub` claim; no call to Auth Service.
3. Task Service checks project membership for project-scoped operations; returns data or 400/403.

### 3.3 Database Per Service

- **auth_db:** `users`, `refresh_tokens`. Used only by Auth Service.
- **task_db:** `projects`, `project_members`, `tasks`, `comments`, `task_assignment_audit`. Used only by Task Service. User identity is the numeric `userId` from JWT; no FK to auth_db.

---

## 4. Project Structure

```
Assignment/
├── ARCHITECTURE.md          ← This file
├── POSTMAN_API_GUIDE.md     ← API testing (request/response JSON)
├── docker-compose.yml       ← PostgreSQL x2 (auth_db, task_db)
├── auth-service/            ← Spring Boot app
│   ├── src/main/java/.../auth/
│   │   ├── config/          ← WebLoggingConfig
│   │   ├── controller/      ← Auth, User, Health
│   │   ├── dto/
│   │   ├── entity/          ← User, RefreshToken
│   │   ├── exception/       ← GlobalExceptionHandler, TokenExpiredException
│   │   ├── repository/
│   │   ├── security/        ← JwtUtil, JwtAuthFilter, SecurityConfig
│   │   └── service/        ← AuthService
│   └── src/main/resources/  ← application.yml, logback-spring.xml
├── task-service/            ← Spring Boot app
│   ├── src/main/java/.../task/
│   │   ├── config/          ← WebLoggingConfig
│   │   ├── controller/     ← Project, Task, Comment, Health
│   │   ├── dto/
│   │   ├── entity/         ← Project, ProjectMember, Task, Comment, TaskAssignmentAudit, enums
│   │   ├── exception/      ← GlobalExceptionHandler
│   │   ├── repository/
│   │   ├── security/       ← JwtUtil (validate only), JwtAuthFilter, SecurityConfig
│   │   └── service/        ← ProjectService, TaskService, CommentService
│   └── src/main/resources/
└── frontend/                ← React SPA
    ├── src/
    │   ├── api/             ← axiosInstance, authApi, projectsApi, tasksApi, tokenStore
    │   ├── components/      ← Layout (sidebar + header)
    │   ├── pages/           ← Login, Register, Dashboard, ProjectTasks, TaskDetailPage
    │   └── store/           ← Redux slices (auth, projects, tasks)
    └── package.json
```

---

## 5. Security Summary

- **Auth Service:** Issues JWT (access + refresh). Refresh tokens stored as SHA-256 hash in DB; midpoint-based rotation; reuse detection invalidates all sessions for that user.
- **Task Service:** Same JWT secret as Auth; validates token and uses `sub` as `userId`. No user table; all authorization is project-membership based.
- **Frontend:** Access token in memory (tokenStore) and optionally persisted; refresh token for refresh endpoint only. Axios interceptor adds Bearer header and handles 401/403 with refresh + retry.

---

## 6. Key Design Decisions

| Decision | Rationale |
|----------|------------|
| Two separate databases | Database-per-service; clear boundaries; independent scaling and deployment. |
| JWT shared secret in Task Service | No network call to Auth on each request; low latency; same secret must be configured in both services. |
| Refresh token in DB (hashed) | Enables revocation and reuse detection; midpoint rotation balances security and UX. |
| Pagination for tasks and comments | Avoids large payloads and N+1; frontend uses page/size and totalElements. |
| Assignment audit table | Append-only history of who was assigned when; unassignedAt set on reassign/unassign. |

---

## 7. Running the System

1. **Databases:** `docker compose up -d` (PostgreSQL on 5432 and 5433).
2. **Auth Service:** From `auth-service/`, run `./gradlew bootRun` (port 8081).
3. **Task Service:** From `task-service/`, run `./gradlew bootRun` (port 8082).
4. **Frontend:** From `frontend/`, run `npm run dev` (port 3000). Configure proxy so `/api/auth` and `/api/users` go to 8081, and `/api/projects`, `/api/tasks` go to 8082 (or use env/base URL).

For API testing with Postman, use **POSTMAN_API_GUIDE.md** for exact URLs, headers, and request/response JSON.
