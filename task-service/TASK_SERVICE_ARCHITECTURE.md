# Task Service — Complete Architecture Document

> Stack: Spring Boot 3 · Spring Security 6 · JJWT · PostgreSQL · Hibernate/JPA · Spring Data (Page) · Gradle

---

## Table of Contents

1. [High-Level Design (HLD)](#1-high-level-design-hld)
2. [Package Structure](#2-package-structure)
3. [Database Design — Full Schema](#3-database-design--full-schema)
4. [Entity Layer — All JPA Entities](#4-entity-layer--all-jpa-entities)
5. [Repository Layer](#5-repository-layer)
6. [Security Layer — Lean JWT Validation](#6-security-layer--lean-jwt-validation)
7. [Service Layer — Business Logic](#7-service-layer--business-logic)
8. [Controller Layer — REST API Reference](#8-controller-layer--rest-api-reference)
9. [DTO Layer](#9-dto-layer)
10. [Pagination — Spring Data Page](#10-pagination--spring-data-page)
11. [Assignment Audit Log](#11-assignment-audit-log)
12. [Exception Handling](#12-exception-handling)
13. [Complete Flow Diagrams](#13-complete-flow-diagrams)
14. [JWT Validation in Microservices — The Shared-Secret Pattern](#14-jwt-validation-in-microservices--the-shared-secret-pattern)
15. [Configuration Deep Dive](#15-configuration-deep-dive)

---

## 1. High-Level Design (HLD)

### System Context

```
┌─────────────────────────────────────────────────────────────────────┐
│                          React Frontend                             │
│                   (Axios + response interceptor)                    │
└─────────────────────┬───────────────────────────────────────────────┘
                      │ GET/POST/PUT/DELETE  port 3000 → proxy → 8082
                      │ Authorization: Bearer <accessToken>
                      ▼
┌─────────────────────────────────────────────────────────────────────┐
│                    TASK SERVICE  :8082                              │
│                                                                     │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │               Spring Security Filter Chain                   │  │
│  │   JwtAuthFilter → validate token → set userId in context     │  │
│  └──────────────────────────────────────────────────────────────┘  │
│                                                                     │
│  ┌────────────────┐  ┌─────────────────┐  ┌────────────────────┐  │
│  │  Controllers   │→ │    Services     │→ │   Repositories     │  │
│  │  ProjectCtrl   │  │  ProjectService │  │  Spring Data JPA   │  │
│  │  TaskCtrl      │  │  TaskService    │  │  (JPQL queries)    │  │
│  │  CommentCtrl   │  │  CommentService │  │                    │  │
│  └────────────────┘  └─────────────────┘  └────────────┬───────┘  │
└───────────────────────────────────────────────────────-─┼──────────┘
                                                          │ JDBC
                                                          ▼
                                            ┌────────────────────────┐
                                            │  PostgreSQL  :5433      │
                                            │  DB: task_db            │
                                            │  projects               │
                                            │  project_members        │
                                            │  tasks                  │
                                            │  comments               │
                                            │  task_assignment_audit  │
                                            └────────────────────────┘
```

> **Note:** Task Service does NOT call Auth Service at runtime. It validates the JWT locally using the shared secret. This is the standard microservice pattern — no inter-service HTTP dependency for every request.

### Responsibilities

| Responsibility | Detail |
|---|---|
| **Project Management** | CRUD for projects; creator becomes OWNER automatically |
| **Member Management** | Add / remove members; OWNER-only for modifications |
| **Task Management** | CRUD for tasks within projects; paginated list with filters |
| **Comment Management** | Post and read paginated comments on tasks; member-only |
| **Assignment Audit Log** | Track every assignment change with `assignedAt` and `unassignedAt` timestamps |
| **Access Control** | Only project members can read/write tasks and comments |

### Design Principles Applied

- **Membership-first authorization**: Every service method calls `requireMembership()` or `requireOwner()` before touching data. Even if a user knows a task ID, they cannot access it without being a project member.
- **No cross-service DB queries**: The task service never queries `auth_db`. User identity comes only from the JWT's `sub` claim.
- **Pagination for lists**: Task list uses Spring Data `Page<T>` — the backend handles LIMIT/OFFSET, not the frontend.
- **Audit trail immutability**: Audit records are append-only. Only `unassignedAt` is updated when an assignee changes.

---

## 2. Package Structure

```
com.taskmgmt.task/
│
├── TaskServiceApplication.java          ← @SpringBootApplication bootstrap
│
├── config/
│   ├── OpenApiConfig.java               ← Swagger/OpenAPI annotation setup
│   └── WebLoggingConfig.java            ← CommonsRequestLoggingFilter bean
│
├── controller/
│   ├── ProjectController.java           ← /api/projects/**
│   ├── TaskController.java              ← /api/projects/{id}/tasks, /api/tasks/{id}
│   ├── CommentController.java           ← /api/tasks/{id}/comments
│   └── HealthController.java            ← /actuator/health
│
├── dto/                                 ← Java Records (immutable transfer objects)
│   ├── CreateProjectRequest.java
│   ├── AddMemberRequest.java
│   ├── CreateTaskRequest.java
│   ├── UpdateTaskRequest.java
│   ├── CreateCommentRequest.java
│   ├── ProjectDto.java
│   ├── ProjectMemberDto.java
│   ├── TaskDto.java
│   ├── CommentDto.java
│   └── TaskAssignmentAuditDto.java
│
├── entity/                              ← JPA entities (mapped to DB tables)
│   ├── Project.java
│   ├── ProjectMember.java
│   ├── MemberRole.java                  ← enum: OWNER, MEMBER
│   ├── Task.java
│   ├── TaskStatus.java                  ← enum: TODO, IN_PROGRESS, IN_REVIEW, DONE
│   ├── Priority.java                    ← enum: LOW, MEDIUM, HIGH, URGENT
│   ├── Comment.java
│   └── TaskAssignmentAudit.java
│
├── exception/
│   └── GlobalExceptionHandler.java      ← @RestControllerAdvice
│
├── repository/                          ← Spring Data JPA interfaces
│   ├── ProjectRepository.java
│   ├── ProjectMemberRepository.java
│   ├── TaskRepository.java              ← contains custom JPQL with pagination
│   ├── CommentRepository.java           ← paginated comment query
│   └── TaskAssignmentAuditRepository.java
│
├── security/
│   ├── SecurityConfig.java              ← filter chain, CORS, stateless policy
│   ├── JwtUtil.java                     ← validate + extract userId from token
│   └── JwtAuthFilter.java              ← OncePerRequestFilter
│
└── service/
    ├── ProjectService.java              ← project + member business logic
    ├── TaskService.java                 ← task CRUD + audit tracking
    └── CommentService.java              ← comment creation + paginated listing
```

---

## 3. Database Design — Full Schema

```sql
-- Projects: top-level containers for tasks
CREATE TABLE projects (
    id            BIGSERIAL PRIMARY KEY,
    name          VARCHAR(200) NOT NULL,
    description   VARCHAR(1000),
    created_by_id BIGINT       NOT NULL,   -- userId from auth-service JWT (no FK across DBs)
    created_at    TIMESTAMP    NOT NULL DEFAULT now(),
    INDEX (created_by_id)
);

-- Project membership: who can access a project and in what role
CREATE TABLE project_members (
    id         BIGSERIAL PRIMARY KEY,
    project_id BIGINT      NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    BIGINT      NOT NULL,       -- userId from auth-service
    role       VARCHAR(20) NOT NULL,       -- 'OWNER' or 'MEMBER'
    joined_at  TIMESTAMP   NOT NULL DEFAULT now(),
    UNIQUE (project_id, user_id)           -- one membership row per user per project
);

-- Tasks: work items belonging to a project
CREATE TABLE tasks (
    id            BIGSERIAL PRIMARY KEY,
    title         VARCHAR(300) NOT NULL,
    description   VARCHAR(2000),
    status        VARCHAR(20)  NOT NULL DEFAULT 'TODO',     -- enum: TaskStatus
    priority      VARCHAR(20)  NOT NULL DEFAULT 'MEDIUM',   -- enum: Priority
    project_id    BIGINT       NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    created_by_id BIGINT       NOT NULL,
    assignee_id   BIGINT,                  -- nullable: unassigned tasks allowed
    created_at    TIMESTAMP    NOT NULL DEFAULT now(),
    updated_at    TIMESTAMP    NOT NULL DEFAULT now(),
    INDEX (project_id),
    INDEX (status),
    INDEX (priority),
    INDEX (assignee_id)
);

-- Comments: threaded comments on tasks
CREATE TABLE comments (
    id         BIGSERIAL PRIMARY KEY,
    content    VARCHAR(2000) NOT NULL,
    task_id    BIGINT        NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    author_id  BIGINT        NOT NULL,     -- userId from JWT
    created_at TIMESTAMP     NOT NULL DEFAULT now(),
    INDEX (task_id)
);

-- Assignment audit: every time a task is assigned or unassigned
CREATE TABLE task_assignment_audit (
    id             BIGSERIAL PRIMARY KEY,
    task_id        BIGINT    NOT NULL,
    assignee_id    BIGINT    NOT NULL,
    assigned_by_id BIGINT    NOT NULL,
    assigned_at    TIMESTAMP NOT NULL DEFAULT now(),
    unassigned_at  TIMESTAMP          -- NULL means currently assigned
);
```

### Entity-Relationship Diagram

```
projects (1) ──────────────── (N) project_members
    │   id ←── project_id (FK)
    │
    └──(1)──────────────────── (N) tasks
           │  project_id (FK)
           │
           └──(1)───────────── (N) comments
                  task_id (FK)

tasks (1) ─────────────────── (N) task_assignment_audit
      id ←── task_id
```

### Index Strategy

| Table | Index | Reason |
|---|---|---|
| `projects` | `created_by_id` | Fast lookup of projects created by a user |
| `tasks` | `project_id` | Every task list query filters by project |
| `tasks` | `status` | Status filter in paginated task list |
| `tasks` | `priority` | Priority filter in paginated task list |
| `tasks` | `assignee_id` | "My Tasks" views filtered by assignee |
| `comments` | `task_id` | All comment queries filter by task |
| `project_members` | `(project_id, user_id)` UNIQUE | Prevents duplicate membership; fast existence check |

---

## 4. Entity Layer — All JPA Entities

### `Project.java`

```java
@Entity
@Table(name = "projects", indexes = @Index(columnList = "created_by_id"))
public class Project {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(length = 1000)
    private String description;

    @Column(name = "created_by_id", nullable = false)
    private Long createdById;      // userId from JWT — stored as plain Long, no cross-DB FK

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    // CascadeType.ALL + orphanRemoval: deleting a project cascades deletes to its tasks
    @OneToMany(mappedBy = "project", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Task> tasks = new ArrayList<>();
}
```

### `ProjectMember.java`

```java
@Entity
@Table(name = "project_members",
    uniqueConstraints = @UniqueConstraint(columnNames = {"project_id", "user_id"}))
public class ProjectMember {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "project_id", nullable = false)
    private Long projectId;         // plain Long — no @ManyToOne to avoid loading Project

    @Column(name = "user_id", nullable = false)
    private Long userId;

    @Enumerated(EnumType.STRING)    // stores "OWNER" / "MEMBER" as string, not integer
    @Column(nullable = false, length = 20)
    private MemberRole role;

    @Column(name = "joined_at", nullable = false, updatable = false)
    private Instant joinedAt = Instant.now();
}
```

**`@Enumerated(EnumType.STRING)` vs `EnumType.ORDINAL`:**
- `ORDINAL` stores `0, 1` — if enum order changes, all existing data is corrupted.
- `STRING` stores `"OWNER", "MEMBER"` — safe to reorder, rename (with migration), or add new values.

### `Task.java`

```java
@Entity
@Table(name = "tasks", indexes = {
    @Index(columnList = "project_id"),
    @Index(columnList = "status"),
    @Index(columnList = "priority"),
    @Index(columnList = "assignee_id")
})
public class Task {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 300)
    private String title;

    @Column(length = 2000)
    private String description;    // nullable — task can have no description

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private TaskStatus status = TaskStatus.TODO;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Priority priority = Priority.MEDIUM;

    // FetchType.LAZY: accessing task.getProject() triggers a SELECT only when called.
    // The paginated task list never calls getProject(), so no JOIN is made.
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    private Project project;

    @Column(name = "created_by_id", nullable = false)
    private Long createdById;

    @Column(name = "assignee_id")
    private Long assigneeId;       // nullable — unassigned tasks

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    private Instant updatedAt = Instant.now();  // manually updated in TaskService.update()

    // Comments are cascade-deleted when the task is deleted
    @OneToMany(mappedBy = "task", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Comment> comments = new ArrayList<>();
}
```

### `Comment.java`

```java
@Entity
@Table(name = "comments", indexes = @Index(columnList = "task_id"))
public class Comment {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, length = 2000)
    private String content;

    // LAZY: fetching a comment does not load the full task object automatically
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "task_id", nullable = false)
    private Task task;

    @Column(name = "author_id", nullable = false)
    private Long authorId;         // userId from JWT

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();
}
```

### `TaskAssignmentAudit.java`

```java
@Entity
@Table(name = "task_assignment_audit")
public class TaskAssignmentAudit {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "task_id", nullable = false)
    private Long taskId;

    @Column(name = "assignee_id", nullable = false)
    private Long assigneeId;       // who was assigned

    @Column(name = "assigned_by_id", nullable = false)
    private Long assignedById;     // who made the assignment (logged-in user)

    @Column(name = "assigned_at", nullable = false)
    private Instant assignedAt = Instant.now();

    @Column(name = "unassigned_at")
    private Instant unassignedAt;  // NULL = currently active assignment
}
```

**Open vs. closed audit record:**
- `unassignedAt = NULL` → this assignment is currently active
- `unassignedAt != NULL` → assignment ended at that timestamp

Only one "open" record per task is allowed at any time (enforced in service layer by `findOpenByTaskId`).

---

## 5. Repository Layer

### `TaskRepository` — Custom JPQL with Pagination

```java
public interface TaskRepository extends JpaRepository<Task, Long> {

    // Standard method-name query: no custom SQL needed
    List<Task> findByProjectIdOrderByCreatedAtDesc(Long projectId);

    // Custom JPQL with dynamic optional filters
    // The (:status IS NULL OR t.status = :status) trick:
    //   If the caller passes null → (:status IS NULL) is TRUE → condition is always satisfied
    //   If the caller passes "TODO" → (:status IS NULL) is FALSE → t.status = 'TODO' is checked
    // This one query handles both "no filter" and "filter by status" cases.
    @Query("SELECT t FROM Task t WHERE t.project.id = :projectId " +
           "AND (:status IS NULL OR t.status = :status) " +
           "AND (:priority IS NULL OR t.priority = :priority) " +
           "ORDER BY t.createdAt DESC")
    Page<Task> findByProjectIdAndFilters(
            @Param("projectId") Long projectId,
            @Param("status") TaskStatus status,
            @Param("priority") Priority priority,
            Pageable pageable);         // Spring appends LIMIT and OFFSET from this

    List<Task> findByAssigneeIdOrderByCreatedAtDesc(Long assigneeId);  // "My Tasks"
}
```

**Generated SQL for paginated filtered query:**
```sql
SELECT t.*
FROM tasks t
WHERE t.project_id = 5
  AND ('TODO' IS NULL OR t.status = 'TODO')
  AND (NULL IS NULL OR t.priority = NULL)
ORDER BY t.created_at DESC
LIMIT 20 OFFSET 0;
```

### `ProjectMemberRepository` — All Queries Used

```java
public interface ProjectMemberRepository extends JpaRepository<ProjectMember, Long> {

    // Used by requireMembership() — called before every task/comment operation
    boolean existsByProjectIdAndUserId(Long projectId, Long userId);

    // Used by requireOwner() — OWNER-only operations (update/delete project, manage members)
    boolean existsByProjectIdAndUserIdAndRole(Long projectId, Long userId, MemberRole role);

    Optional<ProjectMember> findByProjectIdAndUserId(Long projectId, Long userId);

    List<ProjectMember> findByProjectId(Long projectId);  // listMembers()

    // Used by listByUser() to find all projects a user is a member of
    List<ProjectMember> findByUserId(Long userId);

    // deleteByProjectIdAndUserId — JPQL DELETE generated from method name
    void deleteByProjectIdAndUserId(Long projectId, Long userId);
}
```

### `CommentRepository` — Paginated Query

```java
public interface CommentRepository extends JpaRepository<Comment, Long> {
    // Returns newest-first, paginated
    Page<Comment> findByTaskIdOrderByCreatedAtDesc(Long taskId, Pageable pageable);
    // → SELECT * FROM comments WHERE task_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?
}
```

### `TaskAssignmentAuditRepository` — Custom Open Query

```java
public interface TaskAssignmentAuditRepository extends JpaRepository<TaskAssignmentAudit, Long> {

    // Returns all audit records for a task (for the history tab)
    List<TaskAssignmentAudit> findByTaskIdOrderByAssignedAtDesc(Long taskId);

    // Returns the CURRENTLY ACTIVE assignment (unassigned_at IS NULL)
    // Used before a new assignment is created — to close the previous one
    @Query("SELECT a FROM TaskAssignmentAudit a WHERE a.taskId = :taskId AND a.unassignedAt IS NULL")
    Optional<TaskAssignmentAudit> findOpenByTaskId(Long taskId);
}
```

---

## 6. Security Layer — Lean JWT Validation

### Why Task Service Has Its Own `JwtUtil`

In a microservice architecture, two common approaches exist:

| Approach | Pros | Cons |
|---|---|---|
| **Shared secret** (our approach) | Fast, no network call, no SPOF | Secret must be distributed securely |
| **Auth service validation** | Single revocation point | Network call per request, coupling, latency |

Our choice: **shared secret**. Task service has the same secret as auth service. It can validate a JWT's signature without calling auth service at all. The trade-off: if an access token is issued and then the user is "force-disabled," the token is still valid until it expires (15 minutes max). Acceptable for most applications.

### Task Service `JwtUtil` — Minimal (validation only)

```java
@Component
public class JwtUtil {
    private final SecretKey key;

    public JwtUtil(@Value("${jwt.secret}") String secret) {
        this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        // Same key derivation as auth service — identical secrets produce identical keys
    }

    public boolean validateToken(String token) {
        try {
            Jwts.parser().verifyWith(key).build().parseSignedClaims(token);
            return true;
        } catch (JwtException | IllegalArgumentException e) {
            return false;
        }
    }

    public Long getUserIdFromToken(String token) {
        String subject = Jwts.parser().verifyWith(key).build()
            .parseSignedClaims(token).getPayload().getSubject();
        return Long.parseLong(subject);  // "sub" claim = userId string → Long
    }
}
```

No `generateToken()` — task service never creates tokens, only validates them.

### `JwtAuthFilter` — Same Pattern as Auth Service

```java
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(request, response, filterChain) {
        try {
            String token = extractToken(request);  // read "Bearer <token>" from header
            if (StringUtils.hasText(token) && jwtUtil.validateToken(token)) {
                Long userId = jwtUtil.getUserIdFromToken(token);  // extract from "sub" claim

                // Set Authentication — userId is the principal
                // Controllers extract it as: (Long) authentication.getPrincipal()
                UsernamePasswordAuthenticationToken auth =
                    new UsernamePasswordAuthenticationToken(userId, null, Collections.emptyList());
                auth.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                SecurityContextHolder.getContext().setAuthentication(auth);
            }
        } catch (Exception ignored) {
            // If token is missing or invalid, authentication is NOT set.
            // AuthorizationFilter will reject the request with 401.
        }
        filterChain.doFilter(request, response);
    }
}
```

### SecurityConfig — All Endpoints Protected

```java
http
    .cors(cors -> cors.configurationSource(corsConfigurationSource()))
    .csrf(csrf -> csrf.disable())
    .sessionManagement(session ->
        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
    .authorizeHttpRequests(auth -> auth
        .requestMatchers("/actuator/health").permitAll()
        .anyRequest().authenticated())    // every endpoint requires a valid JWT
    .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);
```

---

## 7. Service Layer — Business Logic

### `ProjectService`

#### `listByUser()` — How Projects Are Fetched

```java
@Transactional(readOnly = true)
public List<ProjectDto> listByUser(Long userId) {
    // 1. Find all project memberships for this user
    List<Long> projectIds = projectMemberRepository.findByUserId(userId)
            .stream().map(ProjectMember::getProjectId).toList();

    if (projectIds.isEmpty()) return List.of();

    // 2. Fetch those projects (IN query)
    return projectRepository.findAllById(projectIds)
            .stream()
            .sorted((a, b) -> b.getCreatedAt().compareTo(a.getCreatedAt()))  // newest first
            .map(this::toDto).toList();
}
```

**Why not `findByCreatedByIdOrderByCreatedAtDesc(userId)`?**
That query returns only projects the user CREATED. We want projects the user is a MEMBER OF — which includes projects others created and added them to. So we go through `project_members` first.

#### `create()` — Auto-Enroll Creator as OWNER

```java
@Transactional
public ProjectDto create(CreateProjectRequest request, Long userId) {
    Project project = new Project();
    project.setName(request.name());
    project.setDescription(request.description());
    project.setCreatedById(userId);          // record who created it
    project = projectRepository.save(project);

    // Automatically add creator as OWNER member — without this,
    // the requireMembership() check on every task operation would fail for the creator.
    ProjectMember ownerMembership = new ProjectMember();
    ownerMembership.setProjectId(project.getId());
    ownerMembership.setUserId(userId);
    ownerMembership.setRole(MemberRole.OWNER);
    projectMemberRepository.save(ownerMembership);

    return toDto(project);
}
```

#### Access Control Guards

```java
// Called before every task/comment operation — ensures caller is a project member
public void requireMembership(Long projectId, Long userId) {
    if (!projectMemberRepository.existsByProjectIdAndUserId(projectId, userId)) {
        throw new IllegalArgumentException("Project not found or access denied");
        // Deliberately vague — doesn't leak whether the project exists or not
    }
}

// Called before project update/delete and member management
public void requireOwner(Long projectId, Long userId) {
    if (!projectMemberRepository.existsByProjectIdAndUserIdAndRole(projectId, userId, MemberRole.OWNER)) {
        throw new IllegalArgumentException("Only the project owner can perform this action");
    }
}
```

Both methods throw `IllegalArgumentException` → `GlobalExceptionHandler` → 400 Bad Request. A 403 Forbidden would be more semantically correct, but 400 is used here to avoid leaking project existence (if you get a 403, you know the project exists).

### `TaskService`

#### `listByProject()` — Paginated + Filtered

```java
@Transactional(readOnly = true)
public Page<TaskDto> listByProject(Long projectId, TaskStatus status,
                                    Priority priority, Pageable pageable, Long userId) {
    // Authorization: caller must be a member
    projectService.requireMembership(projectId, userId);

    // Page<Task> → Page<TaskDto> via map()
    // Spring Data's Page.map() creates a new Page with transformed content,
    // preserving all pagination metadata (totalElements, totalPages, etc.)
    return taskRepository.findByProjectIdAndFilters(projectId, status, priority, pageable)
            .map(this::toDto);
}
```

**Why `@Transactional(readOnly = true)` on read methods?**
- Tells the DB driver no writes will happen → can use a read replica if configured
- Hibernate skips "dirty checking" (comparing entity snapshots) → less CPU overhead
- Prevents accidental writes inside the transaction

#### `update()` — Partial Update Pattern

```java
@Transactional
public TaskDto update(Long id, UpdateTaskRequest request, Long userId) {
    Task task = taskRepository.findById(id)
            .orElseThrow(() -> new IllegalArgumentException("Task not found"));
    projectService.requireMembership(task.getProject().getId(), userId);

    // Only update fields that are explicitly provided (non-null)
    // This allows PATCH semantics via PUT: send only the fields you want to change
    if (request.title()       != null) task.setTitle(request.title());
    if (request.description() != null) task.setDescription(request.description());
    if (request.status()      != null) task.setStatus(request.status());
    if (request.priority()    != null) task.setPriority(request.priority());

    // Special assignee logic with audit tracking
    if (request.unassign() != null && request.unassign()) {
        closeOpenAudit(task.getId());      // set unassignedAt = now on current open audit
        task.setAssigneeId(null);
    } else if (request.assigneeId() != null
            && !request.assigneeId().equals(task.getAssigneeId())) {  // changed
        closeOpenAudit(task.getId());      // close previous assignment
        task.setAssigneeId(request.assigneeId());
        createAuditRecord(task.getId(), request.assigneeId(), userId);  // open new audit
    }

    task.setUpdatedAt(Instant.now());      // manually track last update time
    return toDto(taskRepository.save(task));
}
```

#### `toDto()` — No Embedded Comments

```java
private TaskDto toDto(Task t) {
    return new TaskDto(
        t.getId(), t.getTitle(), t.getDescription(),
        t.getStatus(), t.getPriority(),
        t.getProject().getId(),   // triggers LAZY load of project — only getId() is used
        t.getCreatedById(), t.getAssigneeId(),
        t.getCreatedAt(), t.getUpdatedAt()
        // Comments are NOT included — fetched separately via GET /api/tasks/{id}/comments
        // Reason: embedding all N comments in every task in a paginated list causes N+1 queries
    );
}
```

**N+1 problem avoided:**
If we embedded comments in TaskDto, the task list endpoint would produce:
1. `SELECT * FROM tasks WHERE project_id = 5 LIMIT 20` (1 query)
2. `SELECT * FROM comments WHERE task_id = 101` (for task 1)
3. `SELECT * FROM comments WHERE task_id = 102` (for task 2)
4. ... 20 more SELECT queries

By keeping comments separate, the list endpoint executes **1 query** regardless of page size.

### `CommentService`

```java
@Transactional(readOnly = true)
public Page<CommentDto> listByTask(Long taskId, Long userId, Pageable pageable) {
    Task task = taskRepository.findById(taskId)
            .orElseThrow(() -> new IllegalArgumentException("Task not found"));
    // Verify caller has access to the project this task belongs to
    projectService.requireMembership(task.getProject().getId(), userId);

    return commentRepository.findByTaskIdOrderByCreatedAtDesc(taskId, pageable)
            .map(c -> new CommentDto(c.getId(), c.getContent(), c.getAuthorId(),
                                     c.getTask().getId(), c.getCreatedAt()));
}

@Transactional
public CommentDto create(Long taskId, CreateCommentRequest request, Long userId) {
    Task task = taskRepository.findById(taskId)
            .orElseThrow(() -> new IllegalArgumentException("Task not found"));
    projectService.requireMembership(task.getProject().getId(), userId);

    Comment comment = new Comment();
    comment.setContent(request.content());
    comment.setTask(task);
    comment.setAuthorId(userId);

    // Add to task's in-memory list — CascadeType.ALL saves comment when task is saved
    task.getComments().add(comment);
    taskRepository.save(task);

    return new CommentDto(comment.getId(), comment.getContent(),
                          comment.getAuthorId(), taskId, comment.getCreatedAt());
}
```

---

## 8. Controller Layer — REST API Reference

### Project Endpoints

| Method | Path | Body | Response | Auth |
|---|---|---|---|---|
| `GET` | `/api/projects` | — | `List<ProjectDto>` | Member |
| `GET` | `/api/projects/{id}` | — | `ProjectDto` | Member |
| `POST` | `/api/projects` | `CreateProjectRequest` | `ProjectDto` | Any authenticated |
| `PUT` | `/api/projects/{id}` | `CreateProjectRequest` | `ProjectDto` | Owner |
| `DELETE` | `/api/projects/{id}` | — | 204 | Owner |
| `GET` | `/api/projects/{id}/members` | — | `List<ProjectMemberDto>` | Member |
| `POST` | `/api/projects/{id}/members` | `AddMemberRequest` | `ProjectMemberDto` | Owner |
| `DELETE` | `/api/projects/{id}/members/{userId}` | — | 204 | Owner |

### Task Endpoints

| Method | Path | Query Params | Response | Auth |
|---|---|---|---|---|
| `GET` | `/api/projects/{projectId}/tasks` | `page, size, status, priority` | `Page<TaskDto>` | Member |
| `GET` | `/api/tasks/{id}` | — | `TaskDto` | Member |
| `POST` | `/api/projects/{projectId}/tasks` | — | `TaskDto` | Member |
| `PUT` | `/api/tasks/{id}` | — | `TaskDto` | Member |
| `DELETE` | `/api/tasks/{id}` | — | 204 | Member |
| `GET` | `/api/tasks/{id}/audit` | — | `List<TaskAssignmentAuditDto>` | Member |

### Comment Endpoints

| Method | Path | Query Params | Response | Auth |
|---|---|---|---|---|
| `GET` | `/api/tasks/{taskId}/comments` | `page, size` | `Page<CommentDto>` | Member |
| `POST` | `/api/tasks/{taskId}/comments` | — | `CommentDto` | Member |

### Controller Code Pattern

All controllers follow the same pattern — thin HTTP adapters:

```java
@GetMapping("/projects/{projectId}/tasks")
public ResponseEntity<Page<TaskDto>> listByProject(
        @PathVariable Long projectId,
        @RequestParam(defaultValue = "0")  int page,
        @RequestParam(defaultValue = "20") int size,
        @RequestParam(required = false) TaskStatus status,
        @RequestParam(required = false) Priority priority,
        Authentication auth) {                            // injected by Spring from SecurityContext

    Pageable pageable = PageRequest.of(page, Math.min(size, 100));  // cap at 100 per page
    return ResponseEntity.ok(
        taskService.listByProject(projectId, status, priority, pageable, userId(auth)));
}

// Reusable helper — all controllers have this
private Long userId(Authentication auth) {
    return (Long) auth.getPrincipal();  // set by JwtAuthFilter as the JWT "sub" claim
}
```

---

## 9. DTO Layer

All DTOs are **Java Records** (immutable, compiler-generated equals/hashCode/toString):

```java
// Task response — no comments (fetched separately)
public record TaskDto(
    Long id,
    String title,
    String description,
    TaskStatus status,        // "TODO" / "IN_PROGRESS" / "IN_REVIEW" / "DONE"
    Priority priority,        // "LOW" / "MEDIUM" / "HIGH" / "URGENT"
    Long projectId,
    Long createdById,
    Long assigneeId,          // null if unassigned
    Instant createdAt,
    Instant updatedAt
) {}

// Update request — all fields optional (null = don't change)
public record UpdateTaskRequest(
    @Size(max = 300) String title,
    @Size(max = 2000) String description,
    TaskStatus status,
    Priority priority,
    Long assigneeId,
    Boolean unassign          // true = remove assignee (separate from assigneeId to allow explicit unassign)
) {}

// Assignment audit entry
public record TaskAssignmentAuditDto(
    Long id,
    Long taskId,
    Long assigneeId,
    Long assignedById,
    Instant assignedAt,
    Instant unassignedAt      // null = currently active
) {}
```

**Why separate `unassign: true` from `assigneeId`?**
If we only had `assigneeId`, sending `{ "assigneeId": null }` is ambiguous — is it "I want to unassign" or "I didn't include this field"? With `Boolean unassign`, the intent is explicit: `{ "unassign": true }` = force unassign regardless of current assignee.

---

## 10. Pagination — Spring Data Page

### How It Works

```java
// Controller builds a Pageable from request params
Pageable pageable = PageRequest.of(0, 20);
// page=0: first page; size=20: 20 items per page

// Service calls the repository with Pageable
Page<Task> taskPage = taskRepository.findByProjectIdAndFilters(
    projectId, status, priority, pageable
);
// Spring Data generates:
// SELECT * FROM tasks WHERE project_id=5 ORDER BY created_at DESC LIMIT 20 OFFSET 0
// And a count query:
// SELECT COUNT(*) FROM tasks WHERE project_id=5

// Map to DTOs (preserves pagination metadata)
Page<TaskDto> dtoPage = taskPage.map(this::toDto);
```

### Page Response Shape (serialized to JSON)

```json
{
  "content": [
    { "id": 101, "title": "Fix login bug", "status": "IN_PROGRESS", ... },
    { "id": 102, "title": "Add export", "status": "TODO", ... }
  ],
  "totalElements": 42,  ← total tasks matching the filter (for "42 tasks" label)
  "totalPages": 3,
  "number": 0,          ← current page (0-indexed)
  "size": 20,
  "first": true,
  "last": false,
  "empty": false
}
```

### Frontend Consumption

```js
// tasksSlice.js
.addCase(fetchTasks.fulfilled, (state, action) => {
    state.items = action.payload.content           // extract the rows
    state.pagination.page          = action.payload.number
    state.pagination.totalElements = action.payload.totalElements
    state.pagination.totalPages    = action.payload.totalPages
})

// ProjectTasks.jsx — Ant Design Table pagination
<Table
    dataSource={tasks}
    pagination={{
        current:   pagination.page + 1,    // 0-indexed → 1-indexed for UI
        pageSize:  pagination.size,
        total:     pagination.totalElements,
        onChange:  (page) => dispatch(fetchTasks({ projectId, page: page - 1 }))
        //                                    1-indexed → 0-indexed for API
    }}
/>
```

### Comment Pagination — Local State in `TaskDetailPage`

Comments are fetched by the task detail page using local `useState`, not Redux:

```js
const loadComments = (page) => {
    tasksApi.listComments(taskId, page - 1, 10)  // 0-indexed for API
        .then(pageData => {
            setComments(pageData.content)         // 10 comments for this page
            setCommentTotal(pageData.totalElements)
        })
}

<Pagination
    current={commentPage}
    total={commentTotal}
    pageSize={10}
    onChange={handleCommentPageChange}
    showTotal={(total) => `${total} comments`}
/>
```

---

## 11. Assignment Audit Log

### Purpose

Every time a task is assigned or unassigned, a record is written to `task_assignment_audit`. This provides a full, immutable history: who was assigned, by whom, from when to when.

### Audit Record Lifecycle

```
Task created with assigneeId = 5:
  → createAuditRecord(taskId, 5, creatorId)
  → INSERT (task_id=1, assignee_id=5, assigned_by_id=3, assigned_at=now, unassigned_at=NULL)

Task reassigned to userId = 7:
  → closeOpenAudit(taskId)     ← set unassigned_at = now on the open record for userId=5
  → createAuditRecord(taskId, 7, requesterId)
  → INSERT (task_id=1, assignee_id=7, assigned_by_id=3, assigned_at=now, unassigned_at=NULL)

Task unassigned:
  → closeOpenAudit(taskId)     ← set unassigned_at = now on the open record for userId=7
  → task.setAssigneeId(null)
```

### Code

```java
private void createAuditRecord(Long taskId, Long assigneeId, Long assignedById) {
    TaskAssignmentAudit audit = new TaskAssignmentAudit();
    audit.setTaskId(taskId);
    audit.setAssigneeId(assigneeId);
    audit.setAssignedById(assignedById);   // who made this assignment decision
    // assignedAt defaults to Instant.now() in the entity field initializer
    auditRepository.save(audit);
}

private void closeOpenAudit(Long taskId) {
    // Find the one open record (unassignedAt IS NULL) for this task
    auditRepository.findOpenByTaskId(taskId).ifPresent(a -> {
        a.setUnassignedAt(Instant.now());  // stamp it with the unassignment time
        auditRepository.save(a);
    });
    // If there is no open record (task was unassigned), ifPresent is a no-op
}
```

### Audit Log Query

```java
// Returns all records newest-first (for display in the "Assignment History" tab)
@Query("SELECT a FROM TaskAssignmentAudit a WHERE a.taskId = :taskId AND a.unassignedAt IS NULL")
Optional<TaskAssignmentAudit> findOpenByTaskId(Long taskId);

List<TaskAssignmentAudit> findByTaskIdOrderByAssignedAtDesc(Long taskId);
```

### What the Frontend Sees

```json
[
  {
    "id": 3,
    "taskId": 101,
    "assigneeId": 7,
    "assignedById": 3,
    "assignedAt": "2025-01-15T10:30:00Z",
    "unassignedAt": null                    ← currently assigned
  },
  {
    "id": 1,
    "taskId": 101,
    "assigneeId": 5,
    "assignedById": 3,
    "assignedAt": "2025-01-10T09:00:00Z",
    "unassignedAt": "2025-01-15T10:30:00Z" ← was unassigned when userId=7 was assigned
  }
]
```

---

## 12. Exception Handling

```java
@RestControllerAdvice
public class GlobalExceptionHandler {

    // IllegalArgumentException → 400 Bad Request
    // Used for: "Task not found", "User is already a member", "Only owner can..."
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleBadRequest(ex) {
        return ResponseEntity.status(400)
            .body(Map.of("error", ex.getMessage(), "message", ex.getMessage()));
    }

    // Bean Validation failures → 400 with field-level details
    // @NotBlank, @Size, @NotNull violations
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> handleValidation(ex) {
        String msg = ex.getBindingResult().getFieldErrors().stream()
            .map(e -> e.getField() + ": " + e.getDefaultMessage())
            .collect(Collectors.joining(", "));
        return ResponseEntity.status(400).body(Map.of("error", msg, "message", msg));
    }

    // Catch-all → 500
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> handleGeneral(ex) {
        return ResponseEntity.status(500)
            .body(Map.of("error", "Internal server error", "message", ex.getMessage()));
    }
}
```

**All errors return the same JSON shape:**
```json
{ "error": "Task not found", "message": "Task not found" }
```
The Axios interceptor reads `error.response.data.message` to display to the user.

---

## 13. Complete Flow Diagrams

### Create Project Flow

```
POST /api/projects
Authorization: Bearer eyJ...
Body: { "name": "Sprint 1", "description": "..." }
          │
          ▼
[JwtAuthFilter]
  validateToken(eyJ...) → true
  getUserIdFromToken → userId=42
  SecurityContextHolder.setAuthentication(userId=42)
          │
          ▼
[ProjectController.create()]
  userId = (Long) auth.getPrincipal()   → 42
  projectService.create(request, 42)
          │
          ▼
[ProjectService.create()]
  1. new Project(name="Sprint 1", description=..., createdById=42)
  2. projectRepository.save(project)
     → INSERT INTO projects (name, description, created_by_id, created_at) VALUES (...)
     → id = 7 (auto-generated)

  3. new ProjectMember(projectId=7, userId=42, role=OWNER)
     projectMemberRepository.save(...)
     → INSERT INTO project_members (project_id, user_id, role, joined_at) VALUES (7, 42, 'OWNER', now)

  4. return ProjectDto(id=7, name="Sprint 1", ...)
          │
          ▼
Response 200 OK:
{ "id": 7, "name": "Sprint 1", "description": "...", "createdById": 42, "createdAt": "..." }
```

### Create Task with Assignment Flow

```
POST /api/projects/7/tasks
Authorization: Bearer eyJ...
Body: { "title": "Fix login", "status": "TODO", "priority": "HIGH", "assigneeId": 55 }
          │
          ▼
[TaskController.create()]
  userId = 42
  taskService.create(projectId=7, request, userId=42)
          │
          ▼
[TaskService.create()]
  1. requireMembership(7, 42)
     → existsByProjectIdAndUserId(7, 42) → true (42 is OWNER)

  2. projectRepository.findById(7) → project entity

  3. new Task(title, description, status=TODO, priority=HIGH, assigneeId=55, createdById=42)
     taskRepository.save(task)
     → INSERT INTO tasks (...) VALUES (...)
     → id = 101

  4. request.assigneeId() != null (55)
     createAuditRecord(taskId=101, assigneeId=55, assignedById=42)
     → INSERT INTO task_assignment_audit (task_id, assignee_id, assigned_by_id, assigned_at)
       VALUES (101, 55, 42, now)

  5. return TaskDto(id=101, title="Fix login", ...)
          │
          ▼
Response 200 OK: { "id": 101, "title": "Fix login", "status": "TODO", "assigneeId": 55, ... }
```

### Paginated Task List Flow

```
GET /api/projects/7/tasks?page=0&size=20&status=IN_PROGRESS
Authorization: Bearer eyJ...
          │
          ▼
[TaskController.listByProject()]
  projectId=7, page=0, size=20, status=IN_PROGRESS, priority=null
  Pageable pageable = PageRequest.of(0, 20)
  taskService.listByProject(7, IN_PROGRESS, null, pageable, userId=42)
          │
          ▼
[TaskService.listByProject()]
  1. requireMembership(7, 42) → passes

  2. taskRepository.findByProjectIdAndFilters(7, IN_PROGRESS, null, pageable)
     → SELECT t.* FROM tasks t
       WHERE t.project_id = 7
         AND ('IN_PROGRESS' IS NULL OR t.status = 'IN_PROGRESS')
         AND (NULL IS NULL OR t.priority = NULL)
       ORDER BY t.created_at DESC
       LIMIT 20 OFFSET 0;
     + SELECT COUNT(*) FROM tasks WHERE project_id = 7 AND status = 'IN_PROGRESS'
     → Page<Task> { content: [8 tasks], totalElements: 8, totalPages: 1, number: 0 }

  3. page.map(this::toDto) → Page<TaskDto>

          │
          ▼
Response 200 OK:
{
  "content": [ { "id": 101, ... }, { "id": 103, ... }, ... ],
  "totalElements": 8,
  "totalPages": 1,
  "number": 0,
  "size": 20
}
```

### Reassign Task Flow (with Audit)

```
PUT /api/tasks/101
Body: { "assigneeId": 77 }   ← changing from userId=55 to userId=77
          │
          ▼
[TaskService.update()]
  1. findById(101) → task (assigneeId=55)
  2. requireMembership(task.projectId=7, userId=42) → passes

  3. request.assigneeId() = 77 ≠ task.assigneeId = 55 → assignee changed

  4. closeOpenAudit(taskId=101):
       findOpenByTaskId(101) → audit record (assignee=55, unassignedAt=null)
       audit.setUnassignedAt(now)
       auditRepository.save(audit)
       → UPDATE task_assignment_audit SET unassigned_at = now WHERE id = 1

  5. task.setAssigneeId(77)

  6. createAuditRecord(101, 77, 42)
       → INSERT INTO task_assignment_audit (task_id=101, assignee_id=77, assigned_by_id=42, assigned_at=now)

  7. task.setUpdatedAt(now)
     taskRepository.save(task)
     → UPDATE tasks SET assignee_id=77, updated_at=now WHERE id=101

  8. return TaskDto(id=101, assigneeId=77, ...)
```

### Add Comment Flow

```
POST /api/tasks/101/comments
Body: { "content": "Investigated, issue is in OAuth config." }
          │
          ▼
[CommentService.create()]
  1. findById(101) → task
  2. requireMembership(task.projectId=7, userId=42) → passes

  3. new Comment(content=..., task=task, authorId=42)
  4. task.getComments().add(comment)     ← add to in-memory list
  5. taskRepository.save(task)           ← CascadeType.ALL saves the comment too
     → INSERT INTO comments (content, task_id, author_id, created_at) VALUES (...)
     → id = 201

  6. return CommentDto(201, "Investigated...", 42, 101, now)
```

---

## 14. JWT Validation in Microservices — The Shared-Secret Pattern

### How Token Validation Works Without Calling Auth Service

```
Auth Service issues:
  token = HMAC-SHA256(header.payload, sharedSecret)

Task Service validates:
  1. Base64-decode header and payload
  2. Re-compute HMAC-SHA256(header.payload, sharedSecret)
  3. Compare computed signature with token signature
  4. If identical AND exp > now → token is valid
  5. Extract sub claim → userId

No network call to auth service needed.
```

### Why The Secret Must Be Identical

```java
// Auth Service (JwtUtil):
Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8))

// Task Service (JwtUtil):
Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8))
```

Both derive the `SecretKey` from the same string via the same encoding. The `jwt.secret` property in both `application.yml` files must be byte-for-byte identical. If they differ, task service's `validateToken()` will always return false (signature mismatch) → every request returns 401.

### Security Properties

| Property | Value |
|---|---|
| Algorithm | HMAC-SHA256 (symmetric) |
| Key length | ≥256 bits required for HS256 (our default key is 512 bits) |
| Token size | ~200 bytes per token |
| Revocation latency | Up to 15 minutes (access token lifetime) |
| No state stored | Task service needs zero DB tables for auth |

---

## 15. Configuration Deep Dive

### `application.yml`

```yaml
spring:
  datasource:
    url: jdbc:postgresql://${POSTGRES_HOST:localhost}:${POSTGRES_PORT:5433}/task_db
    # Port 5433 (mapped from Docker's internal 5432 for the task postgres container)
    # Auth service uses 5432, task service uses 5433 — two separate DB instances

  jpa:
    hibernate:
      ddl-auto: update
      # Creates/updates tables on startup.
      # With multiple indexes on tasks table, startup may be slower if many rows exist.
    show-sql: false
    # Set to true to see all generated SQL — useful for debugging N+1 issues.

server:
  port: 8082
  # Auth service is on 8081, task service on 8082.
  # Frontend proxy forwards /api/projects/* and /api/tasks/* to 8082.

jwt:
  secret: ${JWT_SECRET:task-management-jwt-secret-key-min-256-bits-for-hs256-algorithm}
  # MUST match auth-service jwt.secret exactly.
  # In production: inject via environment variable, never hardcode.
```

### Docker Compose — Two Separate PostgreSQL Instances

```yaml
services:
  postgres-auth:
    image: postgres:15-alpine
    ports: ["5432:5432"]          # host:container mapping
    environment:
      POSTGRES_DB: auth_db
      POSTGRES_USER: auth_user
      POSTGRES_PASSWORD: auth_secret
    volumes: [postgres_auth_data:/var/lib/postgresql/data]  # persistent storage

  postgres-task:
    image: postgres:15-alpine
    ports: ["5433:5432"]          # note: different host port 5433
    environment:
      POSTGRES_DB: task_db
      POSTGRES_USER: task_user
      POSTGRES_PASSWORD: task_secret
    volumes: [postgres_task_data:/var/lib/postgresql/data]
```

**Why two separate databases?**
Microservices follow the "Database per Service" pattern:
- Auth service data (users, tokens) is completely isolated from task data
- No cross-DB joins possible → clean service boundaries
- Each service can be scaled, migrated, or replaced independently
- A crash in one DB doesn't affect the other

### OpenAPI / Swagger

```java
@OpenAPIDefinition(
    info = @Info(title = "Task Service API", version = "v1"),
    security = @SecurityRequirement(name = "BearerAuth")
)
@SecurityScheme(
    name = "BearerAuth",
    type = SecuritySchemeType.HTTP,
    scheme = "bearer",
    bearerFormat = "JWT"
)
public class OpenApiConfig {}
```

Visiting `http://localhost:8082/swagger-ui.html` shows interactive API docs where you can paste a JWT and test endpoints directly.
