# API Testing Guide (Postman)

Use this document to test all APIs. Base URLs:

- **Auth Service:** `http://localhost:8081`
- **Task Service:** `http://localhost:8082`

For protected endpoints, add header: `Authorization: Bearer <accessToken>` (from login/register/refresh).

---

## 1. Auth Service

### 1.1 Register

**POST** `http://localhost:8081/api/auth/register`

**Request (JSON):**
```json
{
  "name": "Jane Doe",
  "email": "jane@example.com",
  "password": "secret123"
}
```

**Response 200:**
```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiJ9...",
  "refreshToken": "eyJhbGciOiJIUzI1NiJ9...",
  "type": "Bearer",
  "expiresIn": 90,
  "user": {
    "id": 1,
    "name": "Jane Doe",
    "email": "jane@example.com",
    "createdAt": "2025-03-11T10:00:00Z"
  }
}
```

**Error 400 (e.g. duplicate email):**
```json
{
  "error": "Email already registered",
  "message": "Email already registered"
}
```

**Error 400 (validation):**
```json
{
  "error": "email: Enter a valid email, password: At least 6 characters",
  "message": "email: Enter a valid email, password: At least 6 characters"
}
```

---

### 1.2 Login

**POST** `http://localhost:8081/api/auth/login`

**Request (JSON):**
```json
{
  "email": "jane@example.com",
  "password": "secret123"
}
```

**Response 200:** Same shape as Register (accessToken, refreshToken, type, expiresIn, user).

**Error 400:**
```json
{
  "error": "Invalid email or password",
  "message": "Invalid email or password"
}
```

---

### 1.3 Refresh Token

**POST** `http://localhost:8081/api/auth/refresh`

**Request (JSON):**
```json
{
  "refreshToken": "eyJhbGciOiJIUzI1NiJ9..."
}
```
Use the `refreshToken` from login/register response.

**Response 200:** Same as login (new accessToken, possibly new refreshToken, user).

**Error 401:**
```json
{
  "error": "Refresh token is invalid or has expired. Please log in again.",
  "message": "Refresh token is invalid or has expired. Please log in again."
}
```

---

### 1.4 Get current user (protected)

**GET** `http://localhost:8081/api/users/me`  
**Header:** `Authorization: Bearer <accessToken>`

**Response 200:**
```json
{
  "id": 1,
  "name": "Jane Doe",
  "email": "jane@example.com",
  "createdAt": "2025-03-11T10:00:00Z"
}
```

**Response 404:** User not found (body may vary).

---

### 1.5 List all users (protected)

**GET** `http://localhost:8081/api/users`  
**Header:** `Authorization: Bearer <accessToken>`

**Response 200:**
```json
[
  {
    "id": 1,
    "name": "Jane Doe",
    "email": "jane@example.com",
    "createdAt": "2025-03-11T10:00:00Z"
  },
  {
    "id": 2,
    "name": "John Smith",
    "email": "john@example.com",
    "createdAt": "2025-03-11T11:00:00Z"
  }
]
```

---

### 1.6 Get user by ID (protected)

**GET** `http://localhost:8081/api/users/1`  
**Header:** `Authorization: Bearer <accessToken>`

**Response 200:** Single `UserDto` (id, name, email, createdAt).  
**Response 404:** User not found.

---

## 2. Task Service — Projects

All task-service endpoints require: `Authorization: Bearer <accessToken>` (same JWT from auth-service).

### 2.1 List my projects

**GET** `http://localhost:8082/api/projects`

**Response 200:**
```json
[
  {
    "id": 1,
    "name": "Sprint 1",
    "description": "Q1 deliverables",
    "createdById": 1,
    "createdAt": "2025-03-11T12:00:00Z"
  }
]
```

---

### 2.2 Get project by ID

**GET** `http://localhost:8082/api/projects/1`

**Response 200:**
```json
{
  "id": 1,
  "name": "Sprint 1",
  "description": "Q1 deliverables",
  "createdById": 1,
  "createdAt": "2025-03-11T12:00:00Z"
}
```

**Error 400:** `"Project not found"` or `"Project not found or access denied"`.

---

### 2.3 Create project

**POST** `http://localhost:8082/api/projects`

**Request (JSON):**
```json
{
  "name": "Sprint 1",
  "description": "Q1 deliverables"
}
```
`description` is optional.

**Response 200:** Same shape as Get project (id, name, description, createdById, createdAt).

---

### 2.4 Update project

**PUT** `http://localhost:8082/api/projects/1`

**Request (JSON):**
```json
{
  "name": "Sprint 1 Updated",
  "description": "Updated description"
}
```

**Response 200:** Updated project (same shape).  
**Error 400:** `"Only the project owner can perform this action"` if caller is not owner.

---

### 2.5 Delete project

**DELETE** `http://localhost:8082/api/projects/1`

**Response 204:** No content.  
**Error 400:** If not owner or project not found.

---

### 2.6 List project members

**GET** `http://localhost:8082/api/projects/1/members`

**Response 200:**
```json
[
  {
    "userId": 1,
    "role": "OWNER",
    "joinedAt": "2025-03-11T12:00:00Z"
  },
  {
    "userId": 2,
    "role": "MEMBER",
    "joinedAt": "2025-03-11T13:00:00Z"
  }
]
```

---

### 2.7 Add member

**POST** `http://localhost:8082/api/projects/1/members`

**Request (JSON):**
```json
{
  "userId": 2
}
```

**Response 200:** Single member object (userId, role, joinedAt).  
**Error 400:** `"User is already a member"` or `"Only the project owner can perform this action"`.

---

### 2.8 Remove member

**DELETE** `http://localhost:8082/api/projects/1/members/2`

**Response 204:** No content.  
**Error 400:** If not owner or user not a member.

---

## 3. Task Service — Tasks

### 3.1 List tasks (paginated)

**GET** `http://localhost:8082/api/projects/1/tasks?page=0&size=20&status=TODO&priority=HIGH`

Query params (all optional): `page` (default 0), `size` (default 20, max 100), `status` (TODO | IN_PROGRESS | IN_REVIEW | DONE), `priority` (LOW | MEDIUM | HIGH | URGENT).

**Response 200:**
```json
{
  "content": [
    {
      "id": 1,
      "title": "Fix login bug",
      "description": "OAuth redirect issue",
      "status": "TODO",
      "priority": "HIGH",
      "projectId": 1,
      "createdById": 1,
      "assigneeId": 2,
      "createdAt": "2025-03-11T14:00:00Z",
      "updatedAt": "2025-03-11T14:00:00Z"
    }
  ],
  "totalElements": 1,
  "totalPages": 1,
  "number": 0,
  "size": 20,
  "first": true,
  "last": true,
  "empty": false
}
```

---

### 3.2 Get task by ID

**GET** `http://localhost:8082/api/tasks/1`

**Response 200:**
```json
{
  "id": 1,
  "title": "Fix login bug",
  "description": "OAuth redirect issue",
  "status": "TODO",
  "priority": "HIGH",
  "projectId": 1,
  "createdById": 1,
  "assigneeId": 2,
  "createdAt": "2025-03-11T14:00:00Z",
  "updatedAt": "2025-03-11T14:00:00Z"
}
```

---

### 3.3 Create task

**POST** `http://localhost:8082/api/projects/1/tasks`

**Request (JSON):**
```json
{
  "title": "Fix login bug",
  "description": "OAuth redirect issue",
  "status": "TODO",
  "priority": "HIGH",
  "assigneeId": 2
}
```
`description`, `status`, `priority`, `assigneeId` are optional. Defaults: status=TODO, priority=MEDIUM.

**Response 200:** Same shape as Get task.

---

### 3.4 Update task

**PUT** `http://localhost:8082/api/tasks/1`

**Request (JSON):** All fields optional (partial update).
```json
{
  "title": "Fix login bug (updated)",
  "description": "OAuth redirect and session",
  "status": "IN_PROGRESS",
  "priority": "URGENT",
  "assigneeId": 3,
  "unassign": false
}
```
Use `"unassign": true` to clear assignee (assigneeId ignored in that case).

**Response 200:** Updated task (same shape as Get task).

---

### 3.5 Delete task

**DELETE** `http://localhost:8082/api/tasks/1`

**Response 204:** No content.

---

### 3.6 Get task assignment audit

**GET** `http://localhost:8082/api/tasks/1/audit`

**Response 200:**
```json
[
  {
    "id": 2,
    "taskId": 1,
    "assigneeId": 3,
    "assignedById": 1,
    "assignedAt": "2025-03-11T15:00:00Z",
    "unassignedAt": null
  },
  {
    "id": 1,
    "taskId": 1,
    "assigneeId": 2,
    "assignedById": 1,
    "assignedAt": "2025-03-11T14:00:00Z",
    "unassignedAt": "2025-03-11T15:00:00Z"
  }
]
```
`unassignedAt: null` means currently assigned.

---

## 4. Task Service — Comments

### 4.1 List comments (paginated)

**GET** `http://localhost:8082/api/tasks/1/comments?page=0&size=10`

**Response 200:**
```json
{
  "content": [
    {
      "id": 1,
      "content": "Investigated — issue is in OAuth config.",
      "authorId": 1,
      "taskId": 1,
      "createdAt": "2025-03-11T16:00:00Z"
    }
  ],
  "totalElements": 1,
  "totalPages": 1,
  "number": 0,
  "size": 10,
  "first": true,
  "last": true,
  "empty": false
}
```

---

### 4.2 Create comment

**POST** `http://localhost:8082/api/tasks/1/comments`

**Request (JSON):**
```json
{
  "content": "Investigated — issue is in OAuth config."
}
```
`content` max length 2000.

**Response 200:**
```json
{
  "id": 1,
  "content": "Investigated — issue is in OAuth config.",
  "authorId": 1,
  "taskId": 1,
  "createdAt": "2025-03-11T16:00:00Z"
}
```

---

## 5. Health (no auth)

- **GET** `http://localhost:8081/actuator/health` → `{"status":"UP","service":"auth-service"}`
- **GET** `http://localhost:8082/actuator/health` → `{"status":"UP","service":"task-service"}`

---

## 6. Error response format

All errors return JSON with at least:

```json
{
  "error": "Human-readable message",
  "message": "Human-readable message"
}
```

Common HTTP status codes: **400** Bad Request (validation / business rule), **401** Unauthorized (invalid/expired token), **403** Forbidden (no permission), **404** Not Found, **500** Internal Server Error.
