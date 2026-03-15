# Task Management System

**Responsibility: Assignment** — Collaborative task management with user authentication, implemented as two microservices plus a React frontend.

> **Having trouble running?** See **[RUN.md](./RUN.md)** for step-by-step instructions (correct commands for Gradle, Docker, and npm; what to do if you see `command not found`).

## Architecture

- **Auth Service** (port 8081): User registration, login, JWT issuance, user list for assignments.
- **Task Service** (port 8082): Projects, tasks, comments, task assignment; validates JWT with shared secret.
- **Frontend** (port 3000): React + Redux (JavaScript), Vite; proxies API calls to the two backends.
- **PostgreSQL**: Two databases in Docker — `auth_db` (port 5432), `task_db` (port 5433).

See [ARCHITECTURE.md](./ARCHITECTURE.md) for design patterns and API contracts.

## Prerequisites

- Java 17+, Gradle 8+
- Node.js 18+, npm
- Docker & Docker Compose

## Quick Start

### 1. Start databases (required before running auth or task service)

```bash
docker compose up -d
```

This starts `postgres-auth` (port 5432) and `postgres-task` (port 5433). Wait until both are healthy (`docker compose ps`). If you skip this step, auth-service and task-service will fail with **Connection to localhost:5432/5433 refused**.

### 2. Configure environment (optional)

Copy and edit if needed:

```bash
cp .env.example .env
```

Ensure `JWT_SECRET` is the same for both services (see `.env.example`).

### 3. Run Auth Service

```bash
cd auth-service
./gradlew bootRun
```

(If `gradlew` is missing, run `gradle wrapper` once, or use `gradle bootRun`.)  
Uses `auth_db` at `localhost:5432` by default.

### 4. Run Task Service

```bash
cd task-service
./gradlew bootRun
```

Uses `task_db` at `localhost:5433` by default. Must use the same `JWT_SECRET` as Auth Service.

### 5. Run Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000. The dev server proxies `/api/auth`, `/api/users` to 8081 and `/api/projects`, `/api/tasks` to 8082.

## Features

- **Auth**: Register, login, JWT stored in localStorage; logout.
- **Projects**: List, create, update, delete (owned by current user).
- **Tasks**: Create, update, delete; assign to users; filter by status (TODO, IN_PROGRESS, IN_REVIEW, DONE) and priority (LOW, MEDIUM, HIGH, URGENT).
- **Comments**: Add comments to tasks.

## Environment variables

| Variable | Service | Description |
|----------|---------|-------------|
| `POSTGRES_HOST` | both | DB host (default `localhost`) |
| `POSTGRES_PORT` | auth | 5432 for auth_db |
| `POSTGRES_PORT` | task | 5433 for task_db (when DBs on host) |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` | both | Per-service DB user/password |
| `JWT_SECRET` | both | **Must match**; min 256 bits for HS256 |
| `SERVER_PORT` | both | 8081 (auth), 8082 (task) |
| `AUTH_SERVICE_URL` | task | Auth base URL for optional user validation (default `http://localhost:8081`) |

## Project layout

```
Assignment/
├── ARCHITECTURE.md      # High-level design
├── README.md
├── docker-compose.yml   # PostgreSQL (auth_db, task_db)
├── .env.example
├── auth-service/        # Spring Boot (Gradle), JWT, users
├── task-service/        # Spring Boot (Gradle), projects/tasks/comments
└── frontend/            # React, Redux, Vite (JavaScript)
```

## Design patterns (summary)

- **Microservices**: Auth and Task are separate deployable units with their own DBs.
- **Repository + Service layer**: JPA repositories and service classes in both backends.
- **DTOs**: Clear API request/response types; validation with Bean Validation.
- **JWT**: Stateless auth; Task service verifies token with shared secret.
- **Redux Toolkit**: Slices and async thunks for auth, projects, tasks in the frontend.
