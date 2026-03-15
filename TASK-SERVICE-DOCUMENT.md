# Task Service — Comprehensive Technical Document

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [High-Level Design (HLD)](#2-high-level-design-hld)
3. [Low-Level Design (LLD)](#3-low-level-design-lld)
4. [Database Schema & Design](#4-database-schema--design)
5. [Domain Model & Entity Design](#5-domain-model--entity-design)
6. [Service Layer — Business Logic Deep Dive](#6-service-layer--business-logic-deep-dive)
7. [Access Control System](#7-access-control-system)
8. [Task Assignment Audit System](#8-task-assignment-audit-system)
9. [API Reference](#9-api-reference)
10. [Security Layer](#10-security-layer)
11. [Design Patterns Used](#11-design-patterns-used)
12. [Configuration & Environment](#12-configuration--environment)
13. [Error Handling](#13-error-handling)
14. [How Everything Connects — Full Request Lifecycle](#14-how-everything-connects--full-request-lifecycle)

---

## 1. System Overview

The **Task Service** is the second microservice in the system. It manages the entire project and task lifecycle — creation, updates, status changes, assignments, comments, member management, and an immutable audit trail of task assignments.

| Responsibility | Description |
|---|---|
| **Project CRUD** | Create, read, update, delete projects |
| **Project Membership** | Add/remove users as OWNER or MEMBER; enforce role-based access |
| **Task CRUD** | Create, read, update, delete tasks within projects |
| **Task Status Flow** | Move tasks between TODO → IN_PROGRESS → IN_REVIEW → DONE |
| **Task Assignment** | Assign tasks to project members, with full audit log |
| **Comments** | Project members can post threaded comments on tasks |
| **Audit Log** | Immutable record of every assignment/unassignment event per task |

**Tech stack:**
- Java 17, Spring Boot 3.2.0
- Spring Security (JWT validation — same secret as auth-service)
- Spring Data JPA + Hibernate
- PostgreSQL 15 (dedicated `task_db` database)
- Gradle build system
- Port: **8082**

**Key Design Constraint:** The Task Service has **no direct database connection to auth-service's `auth_db`**. It holds only user IDs (Long integers). User names/emails are fetched on the **frontend** by combining task-service data with the users list from auth-service.

---

## 2. High-Level Design (HLD)

### 2.1 Position in the Microservice Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                        FRONTEND (port 3000)                         │
│  React + Redux + Ant Design                                         │
│                                                                     │
│  Vite Proxy:                                                        │
│    /api/auth, /api/users  ──────────────────────► Auth (8081)      │
│    /api/projects, /api/tasks ─────────────────────► Task (8082)    │
└──────────────────────────────────────────────────────────────────────┘
                                          │
                      ┌───────────────────┘
                      │ Authenticated requests
                      │ (JWT Bearer token in header)
                      ▼
┌─────────────────────────────────────────────────────────────────────┐
│                      TASK SERVICE  (port 8082)                      │
│                                                                     │
│  ┌────────────────────────────────────────────────────────────┐    │
│  │                   JwtAuthFilter                            │    │
│  │  Validates token signature locally using shared JWT secret │    │
│  │  Extracts userId → places in SecurityContext               │    │
│  └─────────────────────┬──────────────────────────────────────┘    │
│                        │                                           │
│         ┌──────────────┼────────────────┐                         │
│         ▼              ▼                ▼                         │
│  ProjectController  TaskController  CommentController             │
│         │              │                │                         │
│         └──────────────┼────────────────┘                         │
│                        │                                           │
│              ┌─────────┼──────────┐                               │
│              ▼         ▼          ▼                               │
│         ProjectService TaskService CommentService                 │
│              │         │          │                               │
│              └─────────┼──────────┘                               │
│                        │                                           │
│         ┌──────────────┼──────────────────────────┐               │
│         ▼              ▼                           ▼               │
│  ProjectRepo     TaskRepo/AuditRepo    ProjectMemberRepo           │
│         │              │                           │               │
└─────────┼──────────────┼───────────────────────────┼───────────────┘
          │              │                           │
          ▼              ▼                           ▼
┌───────────────────────────────────────────────────────────────┐
│                 PostgreSQL: task_db                            │
│  Tables: projects, tasks, comments,                           │
│          project_members, task_assignment_audit               │
└───────────────────────────────────────────────────────────────┘
```

### 2.2 Inter-Service Communication Design Decision

**Question:** When a task is assigned to User #42, how does the task-service know that user's name?

**Answer:** It doesn't — and that's intentional.

```
task_service (task_db):
  tasks.assignee_id = 42    ← just a raw number

auth_service (auth_db):
  users.id = 42, name = "Alice"

Frontend:
  1. Fetch tasks from task-service  → [{ assigneeId: 42, ... }]
  2. Fetch all users from auth-service → [{ id: 42, name: "Alice" }]
  3. Join in JavaScript: users.find(u => u.id === task.assigneeId)
  4. Display "Assigned to: Alice"
```

This avoids synchronous HTTP calls between microservices, which would introduce coupling, latency, and failure cascades.

### 2.3 JWT Token Sharing

```
Auth Service signs token:   HMAC-SHA256(payload, SHARED_SECRET) = signature
Task Service validates:     HMAC-SHA256(payload, SHARED_SECRET) must match signature

If the token was tampered: HMAC-SHA256(tampered_payload, SHARED_SECRET) ≠ original signature
→ Rejected

No HTTP call from task-service to auth-service on every request.
```

The shared JWT secret is configured identically in both `application.yml` files.

---

## 3. Low-Level Design (LLD)

### 3.1 Package Structure

```
com.taskmgmt.task
├── TaskServiceApplication.java          ← Spring Boot entry point
├── controller/
│   ├── ProjectController.java           ← /api/projects CRUD + member management
│   ├── TaskController.java              ← /api/tasks, /api/projects/{id}/tasks
│   ├── CommentController.java           ← /api/tasks/{id}/comments
│   └── HealthController.java            ← /actuator/health
├── service/
│   ├── ProjectService.java              ← project CRUD + membership logic
│   ├── TaskService.java                 ← task CRUD + assignment + audit
│   └── CommentService.java              ← comment CRUD
├── security/
│   ├── JwtUtil.java                     ← same as auth-service (validate only)
│   ├── JwtAuthFilter.java               ← same pattern as auth-service
│   └── SecurityConfig.java             ← all endpoints protected
├── entity/
│   ├── Project.java                     ← projects table
│   ├── Task.java                        ← tasks table
│   ├── Comment.java                     ← comments table
│   ├── ProjectMember.java               ← project_members table
│   ├── TaskAssignmentAudit.java         ← task_assignment_audit table
│   ├── MemberRole.java                  ← enum: OWNER | MEMBER
│   ├── TaskStatus.java                  ← enum: TODO | IN_PROGRESS | IN_REVIEW | DONE
│   └── Priority.java                   ← enum: LOW | MEDIUM | HIGH | CRITICAL
├── repository/
│   ├── ProjectRepository.java
│   ├── TaskRepository.java              ← custom JPQL filter query
│   ├── CommentRepository.java
│   ├── ProjectMemberRepository.java
│   └── TaskAssignmentAuditRepository.java
├── dto/
│   ├── CreateProjectRequest.java        ← { name, description }
│   ├── ProjectDto.java                  ← safe outbound projection
│   ├── CreateTaskRequest.java           ← { title, description, status, priority, assigneeId }
│   ├── UpdateTaskRequest.java           ← { title, description, status, priority, assigneeId, unassign }
│   ├── TaskDto.java                     ← task + embedded comments list
│   ├── CommentDto.java
│   ├── CreateCommentRequest.java
│   ├── ProjectMemberDto.java            ← { userId, role, joinedAt }
│   ├── AddMemberRequest.java            ← { userId }
│   └── TaskAssignmentAuditDto.java      ← { id, taskId, assigneeId, assignedById, assignedAt, unassignedAt }
├── exception/
│   └── GlobalExceptionHandler.java
└── config/
    └── OpenApiConfig.java               ← Swagger/OpenAPI documentation config
```

### 3.2 Controller → Service → Repository Call Graph

```
ProjectController.create(request)
  └── projectService.create(request, userId)
        ├── projectRepository.save(project)
        └── projectMemberRepository.save(ownerMembership)  ← auto-add creator as OWNER

ProjectController.addMember(projectId, request)
  └── projectService.addMember(projectId, request, userId)
        ├── requireOwner(projectId, userId)          ← guard
        ├── existsByProjectIdAndUserId check
        └── projectMemberRepository.save(newMember)

TaskController.create(projectId, request)
  └── taskService.create(projectId, request, userId)
        ├── projectService.requireMembership(projectId, userId)   ← guard
        ├── projectRepository.findById(projectId)
        ├── taskRepository.save(task)
        └── if assigneeId: auditRepository.save(newAudit)        ← assignment record

TaskController.update(id, request)
  └── taskService.update(id, request, userId)
        ├── taskRepository.findById(id)
        ├── projectService.requireMembership(project.id, userId)  ← guard
        ├── update fields
        ├── if unassign: closeOpenAudit() + setAssigneeId(null)
        └── if new assigneeId ≠ old: closeOpenAudit() + setAssigneeId() + createAuditRecord()

CommentController.create(taskId, request)
  └── commentService.create(taskId, request, userId)
        ├── taskRepository.findById(taskId)
        ├── projectService.requireMembership(project.id, userId)  ← guard
        └── commentRepository.save(comment)
```

---

## 4. Database Schema & Design

### 4.1 Full Entity-Relationship Diagram

```
┌──────────────────────────────────────┐
│            projects                  │
├──────────────────────────────────────┤
│ id           BIGSERIAL PK            │
│ name         VARCHAR(200) NOT NULL   │
│ description  VARCHAR(1000)           │
│ created_by_id  BIGINT NOT NULL       │ ← user ID from auth-service
│ created_at   TIMESTAMPTZ NOT NULL    │
└──────┬─────────────────┬─────────────┘
       │                 │
       │ 1:N             │ 1:N
       ▼                 ▼
┌──────────────┐  ┌───────────────────────────────────────┐
│   tasks      │  │         project_members               │
├──────────────┤  ├───────────────────────────────────────┤
│ id  BIGSERIAL│  │ id           BIGSERIAL PK             │
│ title        │  │ project_id   BIGINT FK→projects.id    │
│ description  │  │ user_id      BIGINT                   │
│ status ENUM  │  │ role         VARCHAR(20) OWNER|MEMBER │
│ priority ENUM│  │ joined_at    TIMESTAMPTZ              │
│ project_id FK│  │ UNIQUE(project_id, user_id)           │
│ created_by_id│  └───────────────────────────────────────┘
│ assignee_id  │
│ created_at   │
│ updated_at   │
└────┬────┬────┘
     │    │
  1:N│  1:N│
     ▼    ▼
┌──────────────┐  ┌─────────────────────────────────────────┐
│  comments    │  │       task_assignment_audit             │
├──────────────┤  ├─────────────────────────────────────────┤
│ id  BIGSERIAL│  │ id           BIGSERIAL PK               │
│ content      │  │ task_id      BIGINT (logical FK→tasks)  │
│ task_id FK   │  │ assignee_id  BIGINT                     │
│ author_id    │  │ assigned_by_id BIGINT                   │
│ created_at   │  │ assigned_at  TIMESTAMPTZ NOT NULL       │
└──────────────┘  │ unassigned_at TIMESTAMPTZ NULL          │
                  └─────────────────────────────────────────┘
```

### 4.2 `projects` Table

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BIGSERIAL | PK | Auto-increment |
| `name` | VARCHAR(200) | NOT NULL | Project display name |
| `description` | VARCHAR(1000) | nullable | Optional description |
| `created_by_id` | BIGINT | NOT NULL, INDEX | Auth-service user ID; denormalized |
| `created_at` | TIMESTAMPTZ | NOT NULL, immutable | Creation timestamp |

### 4.3 `tasks` Table

| Column | Type | Constraints | Notes |
|---|---|---|---|
| `id` | BIGSERIAL | PK | Auto-increment |
| `title` | VARCHAR(300) | NOT NULL | Task summary |
| `description` | VARCHAR(2000) | nullable | Long-form details |
| `status` | VARCHAR(20) | NOT NULL, ENUM | TODO/IN_PROGRESS/IN_REVIEW/DONE |
| `priority` | VARCHAR(20) | NOT NULL, ENUM | LOW/MEDIUM/HIGH/CRITICAL |
| `project_id` | BIGINT | FK→projects.id, INDEX | Which project this task belongs to |
| `created_by_id` | BIGINT | NOT NULL | Reporter; auth-service user ID |
| `assignee_id` | BIGINT | nullable, INDEX | Current assignee; null if unassigned |
| `created_at` | TIMESTAMPTZ | NOT NULL, immutable | |
| `updated_at` | TIMESTAMPTZ | | Updated on every save |

**Why ENUM stored as STRING (not integer)?**
```java
@Enumerated(EnumType.STRING)
```
- Storing `"TODO"` instead of `0` makes DB rows human-readable
- No risk of ordinal reordering if enum members are reordered in Java code
- SQL queries are self-documenting: `WHERE status = 'IN_PROGRESS'`

**Indexes on tasks:**
- `project_id` — every "list tasks for this project" query uses this
- `status` — filter by status
- `priority` — filter by priority
- `assignee_id` — "find all tasks assigned to me" query

### 4.4 `comments` Table

| Column | Type | Notes |
|---|---|---|
| `id` | BIGSERIAL PK | |
| `content` | VARCHAR(2000) NOT NULL | Comment body |
| `task_id` | BIGINT FK→tasks.id | Cascade delete: task gone → comments gone |
| `author_id` | BIGINT | Auth-service user ID |
| `created_at` | TIMESTAMPTZ | Immutable |

**Cascade:** `@OneToMany(cascade = CascadeType.ALL, orphanRemoval = true)` on `Task.comments`. When a `Task` is deleted, Hibernate issues `DELETE FROM comments WHERE task_id = ?` automatically.

### 4.5 `project_members` Table

| Column | Type | Notes |
|---|---|---|
| `id` | BIGSERIAL PK | |
| `project_id` | BIGINT NOT NULL | Which project |
| `user_id` | BIGINT NOT NULL | Auth-service user ID |
| `role` | VARCHAR(20) NOT NULL | OWNER or MEMBER |
| `joined_at` | TIMESTAMPTZ | When user was added |
| UNIQUE | (project_id, user_id) | One membership per user per project |

The **UNIQUE constraint** is enforced at the database level, independently of the service-layer check `existsByProjectIdAndUserId`. Both guards exist: service layer gives a friendly message, DB constraint is the safety net.

### 4.6 `task_assignment_audit` Table

| Column | Type | Notes |
|---|---|---|
| `id` | BIGSERIAL PK | |
| `task_id` | BIGINT NOT NULL | Which task |
| `assignee_id` | BIGINT NOT NULL | Who was assigned |
| `assigned_by_id` | BIGINT NOT NULL | Who made the assignment |
| `assigned_at` | TIMESTAMPTZ NOT NULL | When assignment started |
| `unassigned_at` | TIMESTAMPTZ | NULL while active; stamped when reassigned/unassigned |

**Audit record lifecycle:**
```
Task created with assigneeId=5:
  INSERT { task_id=1, assignee_id=5, assigned_by_id=2, assigned_at=T1, unassigned_at=NULL }

Task reassigned to assigneeId=7:
  UPDATE { unassigned_at=T2 } WHERE task_id=1 AND unassigned_at IS NULL
  INSERT { task_id=1, assignee_id=7, assigned_by_id=2, assigned_at=T2, unassigned_at=NULL }

Task unassigned:
  UPDATE { unassigned_at=T3 } WHERE task_id=1 AND unassigned_at IS NULL
```

---

## 5. Domain Model & Entity Design

### 5.1 `Project` Entity

```java
@Entity
@Table(name = "projects", indexes = @Index(columnList = "created_by_id"))
public class Project {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @NotBlank @Size(max = 200)
    @Column(nullable = false, length = 200)
    private String name;

    @Column(length = 1000)
    private String description;

    @Column(name = "created_by_id", nullable = false)
    private Long createdById;   // ← raw user ID, no FK across microservices

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    @OneToMany(mappedBy = "project", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Task> tasks = new ArrayList<>();
}
```

**`@Column(updatable = false)`** on `createdAt` prevents Hibernate from ever including it in `UPDATE` statements, regardless of code changes to the field.

### 5.2 `Task` Entity — The Core Domain Object

```java
@Entity
@Table(name = "tasks", indexes = {
    @Index(columnList = "project_id"),   // List tasks per project
    @Index(columnList = "status"),       // Filter by status
    @Index(columnList = "priority"),     // Filter by priority
    @Index(columnList = "assignee_id")   // Find tasks assigned to user
})
public class Task {
    // ...

    @ManyToOne(fetch = FetchType.LAZY)   // ← LAZY: don't load Project unless accessed
    @JoinColumn(name = "project_id", nullable = false)
    private Project project;

    @Column(name = "assignee_id")        // ← nullable: unassigned tasks
    private Long assigneeId;

    @OneToMany(mappedBy = "task", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Comment> comments = new ArrayList<>();
}
```

**`FetchType.LAZY` on @ManyToOne:** When Hibernate loads a `Task`, it does NOT immediately run `SELECT * FROM projects WHERE id = ?`. It creates a proxy object. The actual SQL only fires when `task.getProject()` is called. This is critical for performance — listing 100 tasks would otherwise trigger 100 additional project SELECT queries.

### 5.3 Enums

```java
public enum TaskStatus { TODO, IN_PROGRESS, IN_REVIEW, DONE }
public enum Priority   { LOW, MEDIUM, HIGH, CRITICAL }
public enum MemberRole { OWNER, MEMBER }
```

Why enums instead of strings?
- Compile-time safety: you cannot accidentally pass `"DONE_MAYBE"` where a `TaskStatus` is expected
- Hibernate validates on insert: invalid values are caught before touching the DB
- IntelliJ/IDE provides completion and refactoring support

### 5.4 DTO Design — The `UpdateTaskRequest` Record

```java
public record UpdateTaskRequest(
    @Size(max = 300) String title,
    @Size(max = 2000) String description,
    TaskStatus status,
    Priority priority,
    Long assigneeId,
    Boolean unassign      // ← explicit unassign flag
) {}
```

**Why the `unassign` boolean?** Consider the ambiguity:
- `{ assigneeId: null }` — does this mean "please unassign" or "I didn't include assigneeId in this PATCH"?
- Java records default null for absent fields, so there's no way to distinguish "set to null intentionally" vs "not provided"
- `{ unassign: true }` is explicit intent with no ambiguity

### 5.5 `TaskDto` — The Full Response Object

```java
public record TaskDto(
    Long id,
    String title,
    String description,
    TaskStatus status,
    Priority priority,
    Long projectId,
    Long createdById,
    Long assigneeId,
    Instant createdAt,
    Instant updatedAt,
    List<CommentDto> comments   // ← embedded, eagerly included
) {}
```

Comments are embedded directly in the TaskDto. This saves a round-trip: the frontend gets task + all comments in one request, avoiding a separate `/api/tasks/{id}/comments` call.

---

## 6. Service Layer — Business Logic Deep Dive

### 6.1 `ProjectService`

**`create()` — Atomic Project + Membership Creation**

```java
@Transactional
public ProjectDto create(CreateProjectRequest request, Long userId) {
    Project project = new Project();
    project.setName(request.name());
    project.setDescription(request.description());
    project.setCreatedById(userId);
    project = projectRepository.save(project);          // Step 1: create project

    ProjectMember ownerMembership = new ProjectMember();
    ownerMembership.setProjectId(project.getId());      // project.getId() works after save()
    ownerMembership.setUserId(userId);
    ownerMembership.setRole(MemberRole.OWNER);
    projectMemberRepository.save(ownerMembership);      // Step 2: add creator as OWNER

    return toDto(project);
}
```

`@Transactional` wraps both saves. If the membership insert fails (e.g., constraint violation), the project insert is also rolled back — no orphaned projects without owners.

**`listByUser()` — Only Show Joined Projects**

```java
@Transactional(readOnly = true)
public List<ProjectDto> listByUser(Long userId) {
    List<Long> projectIds = projectMemberRepository.findByUserId(userId)
        .stream().map(ProjectMember::getProjectId).toList();
    if (projectIds.isEmpty()) return List.of();
    return projectRepository.findAllById(projectIds)
        .stream()
        .sorted((a, b) -> b.getCreatedAt().compareTo(a.getCreatedAt()))  // newest first
        .map(this::toDto).toList();
}
```

A user only sees projects they are a member of. This is the foundation of the access control model.

### 6.2 `TaskService` — Full Assignment Logic

```java
@Transactional
public TaskDto update(Long id, UpdateTaskRequest request, Long userId) {
    Task task = taskRepository.findById(id)
        .orElseThrow(() -> new IllegalArgumentException("Task not found"));

    // Access guard: must be a member of the task's project
    projectService.requireMembership(task.getProject().getId(), userId);

    // Partial update pattern: only update non-null fields
    if (request.title() != null)       task.setTitle(request.title());
    if (request.description() != null) task.setDescription(request.description());
    if (request.status() != null)      task.setStatus(request.status());
    if (request.priority() != null)    task.setPriority(request.priority());

    // Assignment change with audit trail
    if (request.unassign() != null && request.unassign()) {
        // Explicit unassign: close the current open audit record
        closeOpenAudit(task.getId());
        task.setAssigneeId(null);
    } else if (request.assigneeId() != null && !request.assigneeId().equals(task.getAssigneeId())) {
        // New assignee (different from current): rotate audit records
        closeOpenAudit(task.getId());           // stamp unassignedAt on old record
        task.setAssigneeId(request.assigneeId());
        createAuditRecord(task.getId(), request.assigneeId(), userId);  // new open record
    }
    // If assigneeId equals current assigneeId: no audit change needed

    task.setUpdatedAt(Instant.now());
    return toDto(taskRepository.save(task));
}
```

**Audit helper methods:**

```java
private void createAuditRecord(Long taskId, Long assigneeId, Long assignedById) {
    TaskAssignmentAudit audit = new TaskAssignmentAudit();
    audit.setTaskId(taskId);
    audit.setAssigneeId(assigneeId);
    audit.setAssignedById(assignedById);
    // assignedAt defaults to Instant.now() in the entity
    auditRepository.save(audit);
}

private void closeOpenAudit(Long taskId) {
    // Find the ONE record where unassignedAt is NULL (currently active)
    auditRepository.findOpenByTaskId(taskId).ifPresent(a -> {
        a.setUnassignedAt(Instant.now());
        auditRepository.save(a);
    });
}
```

### 6.3 `CommentService`

```java
@Transactional
public CommentDto create(Long taskId, CreateCommentRequest request, Long userId) {
    Task task = taskRepository.findById(taskId)
        .orElseThrow(() -> new IllegalArgumentException("Task not found"));
    projectService.requireMembership(task.getProject().getId(), userId);

    Comment comment = new Comment();
    comment.setContent(request.content());
    comment.setTask(task);
    comment.setAuthorId(userId);
    comment = commentRepository.save(comment);
    return new CommentDto(comment.getId(), comment.getContent(), comment.getAuthorId(), taskId, comment.getCreatedAt());
}
```

Only project members (OWNER or MEMBER) can comment. Non-members trying to comment get a 400 "access denied" from `requireMembership`.

### 6.4 `TaskRepository` Custom Query

```java
public interface TaskRepository extends JpaRepository<Task, Long> {

    @Query("SELECT t FROM Task t LEFT JOIN FETCH t.comments WHERE t.project.id = :projectId " +
           "AND (:status IS NULL OR t.status = :status) " +
           "AND (:priority IS NULL OR t.priority = :priority) " +
           "ORDER BY t.createdAt DESC")
    List<Task> findByProjectIdAndFilters(
        @Param("projectId") Long projectId,
        @Param("status") TaskStatus status,
        @Param("priority") Priority priority
    );
}
```

`LEFT JOIN FETCH t.comments` — this is a critical optimization. Without it, loading 50 tasks would trigger 50 additional `SELECT * FROM comments WHERE task_id = ?` queries (the **N+1 problem**). With the JOIN FETCH, Hibernate loads tasks and all their comments in a **single SQL JOIN query**.

---

## 7. Access Control System

### 7.1 Role-Based Access Matrix

| Action | OWNER | MEMBER | Non-Member |
|---|---|---|---|
| View project tasks | ✓ | ✓ | ✗ |
| Create task | ✓ | ✓ | ✗ |
| Update task | ✓ | ✓ | ✗ |
| Delete task | ✓ | ✓ | ✗ |
| Add comment | ✓ | ✓ | ✗ |
| View members | ✓ | ✓ | ✗ |
| Add member | ✓ | ✗ | ✗ |
| Remove member | ✓ | ✗ | ✗ |
| Edit project | ✓ | ✗ | ✗ |
| Delete project | ✓ | ✗ | ✗ |

### 7.2 Guard Implementation

```java
// Membership check (OWNER or MEMBER)
public void requireMembership(Long projectId, Long userId) {
    if (!projectMemberRepository.existsByProjectIdAndUserId(projectId, userId)) {
        throw new IllegalArgumentException("Project not found or access denied");
    }
}

// Owner-only check
public void requireOwner(Long projectId, Long userId) {
    if (!projectMemberRepository.existsByProjectIdAndUserIdAndRole(projectId, userId, MemberRole.OWNER)) {
        throw new IllegalArgumentException("Only the project owner can perform this action");
    }
}
```

**Why "Project not found or access denied" (not separate messages)?** Security principle: never reveal whether a resource exists to unauthorized users. If we said "Project not found" to a non-member vs "Access denied" to a member, an attacker could enumerate valid project IDs.

### 7.3 Repository Guard Methods

```java
public interface ProjectMemberRepository extends JpaRepository<ProjectMember, Long> {
    boolean existsByProjectIdAndUserId(Long projectId, Long userId);
    boolean existsByProjectIdAndUserIdAndRole(Long projectId, Long userId, MemberRole role);
    List<ProjectMember> findByProjectId(Long projectId);
    List<ProjectMember> findByUserId(Long userId);
    void deleteByProjectIdAndUserId(Long projectId, Long userId);
    Optional<ProjectMember> findByProjectIdAndUserId(Long projectId, Long userId);
}
```

These are all JPA-derived queries. `existsByProjectIdAndUserId` generates:
```sql
SELECT COUNT(*) > 0 FROM project_members WHERE project_id = ? AND user_id = ?
```

The `existsBy` queries are extremely fast: they short-circuit on the first match and benefit from the composite index implied by the UNIQUE constraint.

---

## 8. Task Assignment Audit System

### 8.1 Why an Audit Log?

In team environments:
- "Who assigned this task to me?"
- "When did this task stop being assigned to Alice?"
- Compliance requirements for regulated industries
- Post-mortem investigations

### 8.2 Audit Lifecycle State Machine

```
                    ┌─────────────────────────────────┐
                    │     Task Created (no assignee)   │
                    └──────────────────┬──────────────┘
                                       │ assigneeId set on create
                                       ▼
                    ┌─────────────────────────────────┐
                    │  Audit Record { assignee=A,      │
                    │    assignedAt=T1, unassigned=NULL}│ ← OPEN
                    └──┬───────────────────────────────┘
                       │
              ┌────────┴──────────────────────────────┐
              │                                       │
         Reassigned to B                          Unassigned
              │                                       │
              ▼                                       ▼
  Update { unassignedAt=T2 }           Update { unassignedAt=T2 }
  INSERT { assignee=B, T2, NULL }      Task.assigneeId = null
              │                                       │
              ▼ (another reassignment)                ▼
  Update { unassignedAt=T3 }           (no open audit record)
  INSERT { assignee=C, T3, NULL }
```

### 8.3 `TaskAssignmentAuditRepository`

```java
public interface TaskAssignmentAuditRepository extends JpaRepository<TaskAssignmentAudit, Long> {

    // Fetch all historical records for a task (most recent first)
    List<TaskAssignmentAudit> findByTaskIdOrderByAssignedAtDesc(Long taskId);

    // Find the currently open assignment (unassignedAt = null)
    @Query("SELECT a FROM TaskAssignmentAudit a WHERE a.taskId = :taskId AND a.unassignedAt IS NULL")
    Optional<TaskAssignmentAudit> findOpenByTaskId(@Param("taskId") Long taskId);
}
```

`findOpenByTaskId` is a JPQL query (not a derived method) because "IS NULL" on a nullable field doesn't map to a simple method name pattern. It finds the single open record — there is at most one open record per task at any time (invariant maintained by the service layer).

---

## 9. API Reference

### Project Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/projects` | Any member | List all projects where current user is a member |
| POST | `/api/projects` | Any user | Create new project (caller becomes OWNER) |
| GET | `/api/projects/{id}` | Member | Get one project |
| PUT | `/api/projects/{id}` | OWNER only | Update name/description |
| DELETE | `/api/projects/{id}` | OWNER only | Delete project + cascade tasks + comments |
| GET | `/api/projects/{id}/members` | Member | List all members with roles |
| POST | `/api/projects/{id}/members` | OWNER only | Add new member |
| DELETE | `/api/projects/{id}/members/{userId}` | OWNER only | Remove a member |

### Task Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/projects/{id}/tasks` | Member | List tasks (optional ?status= & ?priority= filters) |
| POST | `/api/projects/{id}/tasks` | Member | Create task in project |
| GET | `/api/tasks/{id}` | Member | Get single task with comments |
| PUT | `/api/tasks/{id}` | Member | Update task fields |
| DELETE | `/api/tasks/{id}` | Member | Delete task |
| GET | `/api/tasks/{id}/audit` | Member | Get full assignment history |

### Comment Endpoints

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/tasks/{id}/comments` | Member | Add a comment |
| GET | `/api/tasks/{id}/comments` | Member | List comments |
| DELETE | `/api/comments/{id}` | Author or OWNER | Delete a comment |

### Sample Task Response

```json
{
  "id": 15,
  "title": "Implement login page",
  "description": "Use Ant Design form components...",
  "status": "IN_PROGRESS",
  "priority": "HIGH",
  "projectId": 3,
  "createdById": 1,
  "assigneeId": 2,
  "createdAt": "2026-03-10T10:00:00Z",
  "updatedAt": "2026-03-12T08:30:00Z",
  "comments": [
    {
      "id": 7,
      "content": "Started working on the form validation",
      "authorId": 2,
      "taskId": 15,
      "createdAt": "2026-03-11T14:22:00Z"
    }
  ]
}
```

### Sample Audit Log Response

```json
[
  {
    "id": 3,
    "taskId": 15,
    "assigneeId": 2,
    "assignedById": 1,
    "assignedAt": "2026-03-11T09:00:00Z",
    "unassignedAt": null
  },
  {
    "id": 1,
    "taskId": 15,
    "assigneeId": 5,
    "assignedById": 1,
    "assignedAt": "2026-03-10T10:00:00Z",
    "unassignedAt": "2026-03-11T09:00:00Z"
  }
]
```

---

## 10. Security Layer

### 10.1 JWT Validation in Task Service

The task-service contains identical `JwtUtil` and `JwtAuthFilter` code as the auth-service:

```java
// application.yml
jwt:
  secret: ${JWT_SECRET:task-management-jwt-secret-key-min-256-bits-for-hs256-algorithm}
  # No access-expiration-ms needed — task service only validates, never generates
```

The task service only needs `validateToken()` and `getUserIdFromToken()` — it never generates tokens.

### 10.2 All Endpoints Are Protected

Unlike auth-service (which had public endpoints), task-service has **no public paths**:

```java
.authorizeHttpRequests(auth -> auth
    .requestMatchers("/actuator/health").permitAll()
    .anyRequest().authenticated()  // ALL task/project/comment endpoints require JWT
)
```

A request without a valid JWT gets 403 Forbidden immediately from the security filter chain.

### 10.3 User Identity Extraction in Controllers

```java
@PostMapping("/{id}/tasks")
public ResponseEntity<TaskDto> createTask(
    @PathVariable Long id,
    @Valid @RequestBody CreateTaskRequest request,
    Authentication authentication   // ← injected by Spring Security
) {
    Long userId = (Long) authentication.getPrincipal();  // set by JwtAuthFilter
    return ResponseEntity.ok(taskService.create(id, request, userId));
}
```

The `userId` extracted from the JWT is used in every service method for access control — it's the authoritative identity that cannot be spoofed.

---

## 11. Design Patterns Used

### 11.1 Repository Pattern

All five repositories extend `JpaRepository<Entity, Long>`, providing standard CRUD operations plus custom derived/JPQL queries. Zero boilerplate implementation classes.

### 11.2 Service Layer Pattern (Facade)

`ProjectService`, `TaskService`, `CommentService` are the **facade** between controllers and repositories. Controllers never call repositories directly. This enables:
- Business rule enforcement (access checks, cascading audit records) in one place
- Unit-testable business logic isolated from HTTP and DB concerns

### 11.3 Guard Clause Pattern

```java
// Instead of deep nesting:
if (isMember) {
    if (isValidTask) {
        // ... do work
    }
}

// Use early returns (guard clauses):
projectService.requireMembership(projectId, userId);  // throws if not member
Task task = taskRepository.findById(id).orElseThrow(...);  // throws if not found
// ... do work
```

This makes the happy path straight and eliminates nesting.

### 11.4 Immutable Audit Record Pattern (Append-Only Log)

Audit records are never truly deleted or modified (only `unassignedAt` is stamped). This creates an append-only audit log — a key pattern in financial, compliance, and collaborative systems.

### 11.5 Partial Update Pattern (PATCH-like behavior on PUT)

```java
if (request.title() != null)       task.setTitle(request.title());
if (request.description() != null) task.setDescription(request.description());
```

Rather than requiring all fields on every update, only non-null request fields are applied. This allows the frontend to send `{ status: "DONE" }` without needing to re-send title, description, etc.

### 11.6 N+1 Query Prevention (JOIN FETCH)

```java
@Query("SELECT t FROM Task t LEFT JOIN FETCH t.comments WHERE t.project.id = :projectId ...")
```

The explicit FETCH JOIN collapses what would be N+1 queries into a single JOIN query.

---

## 12. Configuration & Environment

### 12.1 `application.yml` Key Settings

| Property | Default | Purpose |
|---|---|---|
| `server.port` | 8082 | Task service HTTP port |
| `spring.datasource.url` | `localhost:5433/task_db` | PostgreSQL on port 5433 |
| `spring.jpa.hibernate.ddl-auto` | `update` | Auto-create/alter tables |
| `jwt.secret` | (same as auth-service) | **Must match auth-service exactly** |
| HikariCP `maximum-pool-size` | 10 | Max concurrent DB connections |

### 12.2 Why Port 5433 for task_db?

Both databases run on the same Docker host during development. Since each PostgreSQL container's internal port is 5432:

```yaml
# docker-compose.yml
postgres-auth:
  ports:
    - "5432:5432"    # host:5432 → container:5432 (auth_db)

postgres-task:
  ports:
    - "5433:5432"    # host:5433 → container:5432 (task_db)
```

The task service connects to `localhost:5433`, which Docker routes to `task_db`'s container.

---

## 13. Error Handling

### 13.1 `GlobalExceptionHandler`

```java
@RestControllerAdvice
public class GlobalExceptionHandler {

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleBadRequest(IllegalArgumentException ex) {
        // 400 Bad Request — validation failures, "not found", "access denied"
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .body(Map.of("error", msg, "message", msg));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> handleValidation(MethodArgumentNotValidException ex) {
        // 400 — @Valid annotation failures (missing required fields, size violations)
        String msg = ex.getBindingResult().getFieldErrors().stream()
            .map(e -> e.getField() + ": " + e.getDefaultMessage())
            .collect(Collectors.joining(", "));
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
            .body(Map.of("error", msg, "message", msg));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> handleGeneral(Exception ex) {
        // 500 — unexpected errors
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
            .body(Map.of("error", "Internal server error", "message", "Internal server error"));
    }
}
```

### 13.2 Error Response Consistency

Every error response has both `error` and `message` keys — the frontend's `authenticatedRequest()` reads `j.message || j.error` to extract the display message regardless of which key the server used.

---

## 14. How Everything Connects — Full Request Lifecycle

### 14.1 Create Task (Full Flow)

```
Browser: POST /api/projects/3/tasks
Headers: Authorization: Bearer eyJhbGci...
Body: { "title": "Fix login bug", "priority": "HIGH", "assigneeId": 7 }

1. Vite proxy: /api/projects → http://localhost:8082

2. task-service JwtAuthFilter:
   a. Extracts token from Authorization header
   b. jwtUtil.validateToken(token) → true (signature valid, not expired)
   c. jwtUtil.getUserIdFromToken(token) → userId = 1
   d. SecurityContextHolder.setAuthentication(UsernamePasswordAuthenticationToken(1, null, []))

3. Spring Security checks: .anyRequest().authenticated() → userId=1 present → ALLOW

4. TaskController.createTask(projectId=3, request, authentication)
   └── userId = (Long) authentication.getPrincipal()  → 1

5. TaskService.create(projectId=3, request, userId=1)
   a. projectService.requireMembership(3, 1)
      └── projectMemberRepository.existsByProjectIdAndUserId(3, 1) → true ✓
   b. projectRepository.findById(3) → Project{ name="Team Alpha" }
   c. task = new Task{ title="Fix login bug", priority=HIGH, project=..., createdById=1, assigneeId=7 }
   d. taskRepository.save(task) → id = 42
   e. createAuditRecord(taskId=42, assigneeId=7, assignedById=1)
      └── auditRepository.save({ taskId=42, assigneeId=7, assignedById=1, assignedAt=now, unassignedAt=null })
   f. toDto(task) → TaskDto{ id=42, title="Fix login bug", ... }

6. Response: 200 OK
   { "id": 42, "title": "Fix login bug", "priority": "HIGH", "assigneeId": 7, "comments": [], ... }

7. Frontend:
   a. tasksSlice.createTask.fulfilled → state.items.unshift(payload)
   b. KanbanBoard re-renders: new card appears in HIGH priority / TODO column
```

### 14.2 Drag Task to "Done" (Kanban Status Change)

```
User drags task card from TODO column and drops in DONE column

1. KanbanBoard.handleDragEnd({ active: { id: 42 }, over: { id: "DONE" } })
   a. Finds targetColumn = "DONE"
   b. task.status ("TODO") ≠ "DONE"
   c. Calls onStatusChange(task, "DONE")

2. ProjectTasks.handleStatusChange(task, "DONE")
   └── dispatch(updateTask({ id: 42, fields: { status: "DONE" } }))

3. tasksApi.update(42, { status: "DONE" })
   └── PUT /api/tasks/42  Body: { "status": "DONE" }

4. task-service TaskService.update(42, { status: "DONE" }, userId=1)
   a. taskRepository.findById(42) → task found
   b. requireMembership(task.project.id, 1) → ✓
   c. task.setStatus(DONE)
   d. assigneeId fields: null → no audit change needed
   e. taskRepository.save(task) → returns updated task

5. Frontend: updateTask.fulfilled → state.items[i] = updatedTask
   Redux state now has task 42 with status = "DONE"
   KanbanBoard re-renders: card moves from TODO column to DONE column
```

### 14.3 View Assignment History

```
User clicks "Assignment History" tab in TaskTicketDrawer

1. TaskTicketDrawer useEffect:
   dispatch(fetchAuditLog(task.id=42))

2. tasksApi.getAuditLog(42) → GET /api/tasks/42/audit

3. task-service TaskController.getAuditLog(42, auth)
   └── taskService.getAuditLog(42, userId=1)
       a. task = taskRepository.findById(42) ✓
       b. requireMembership(project.id, 1) ✓
       c. auditRepository.findByTaskIdOrderByAssignedAtDesc(42)
          → [{ assigneeId:7, assignedById:1, assignedAt:T1, unassignedAt:null }]
       d. map to TaskAssignmentAuditDto list

4. Frontend fetchAuditLog.fulfilled → state.tasks.auditLog = payload

5. TaskTicketDrawer renders Timeline:
   "User #7 (Alice) assigned by User #1 (Bob) on Mar 12, 2026 — (current)"
```

---

*End of Task Service Technical Document*
