package com.taskmgmt.task.controller;

import com.taskmgmt.task.dto.CreateTaskRequest;
import com.taskmgmt.task.dto.TaskAssignmentAuditDto;
import com.taskmgmt.task.dto.TaskDto;
import com.taskmgmt.task.dto.UpdateTaskRequest;
import com.taskmgmt.task.entity.Priority;
import com.taskmgmt.task.entity.TaskStatus;
import com.taskmgmt.task.service.TaskService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * REST controller for task operations.
 *
 * Pagination on GET /api/projects/{projectId}/tasks:
 *   ?page=0&size=20   → first page of 20 tasks (default)
 *   ?page=1&size=20   → second page
 *   ?status=TODO      → filtered (can combine with page/size)
 *
 * Response shape for the list endpoint (Spring Page):
 *   {
 *     "content":        [ ...TaskDto ],
 *     "totalElements":  42,
 *     "totalPages":     3,
 *     "number":         0,       ← current page (0-indexed)
 *     "size":           20
 *   }
 *
 * The frontend reads "content" for the rows and "totalElements" for the
 * Ant Design Table's pagination component.
 */
@RestController
@RequestMapping("/api")
public class TaskController {

    private final TaskService taskService;

    public TaskController(TaskService taskService) {
        this.taskService = taskService;
    }

    /**
     * GET /api/projects/{projectId}/tasks
     *
     * Returns a paginated list of tasks. Supports optional filters and pagination.
     *
     * @param page     zero-based page index (default 0)
     * @param size     number of items per page (default 20, max capped by service)
     * @param status   optional TaskStatus filter
     * @param priority optional Priority filter
     */
    @GetMapping("/projects/{projectId}/tasks")
    public ResponseEntity<Page<TaskDto>> listByProject(
            @PathVariable Long projectId,
            @RequestParam(defaultValue = "0")  int page,
            @RequestParam(defaultValue = "20") int size,
            @RequestParam(required = false) TaskStatus status,
            @RequestParam(required = false) Priority priority,
            Authentication auth) {

        Pageable pageable = PageRequest.of(page, Math.min(size, 100)); // cap at 100
        return ResponseEntity.ok(
                taskService.listByProject(projectId, status, priority, pageable, userId(auth)));
    }

    /** GET /api/tasks/{id} — single task by id (no comments embedded). */
    @GetMapping("/tasks/{id}")
    public ResponseEntity<TaskDto> get(@PathVariable Long id, Authentication auth) {
        return ResponseEntity.ok(taskService.getById(id, userId(auth)));
    }

    /** POST /api/projects/{projectId}/tasks — create a new task. */
    @PostMapping("/projects/{projectId}/tasks")
    public ResponseEntity<TaskDto> create(
            @PathVariable Long projectId,
            @Valid @RequestBody CreateTaskRequest request,
            Authentication auth) {
        return ResponseEntity.ok(taskService.create(projectId, request, userId(auth)));
    }

    /** PUT /api/tasks/{id} — partial update (title, description, status, priority, assignee). */
    @PutMapping("/tasks/{id}")
    public ResponseEntity<TaskDto> update(
            @PathVariable Long id,
            @Valid @RequestBody UpdateTaskRequest request,
            Authentication auth) {
        return ResponseEntity.ok(taskService.update(id, request, userId(auth)));
    }

    /** DELETE /api/tasks/{id} — delete a task and its comments/audit records. */
    @DeleteMapping("/tasks/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id, Authentication auth) {
        taskService.delete(id, userId(auth));
        return ResponseEntity.noContent().build();
    }

    /** GET /api/tasks/{id}/audit — full assignment history for a task. */
    @GetMapping("/tasks/{id}/audit")
    public ResponseEntity<List<TaskAssignmentAuditDto>> auditLog(
            @PathVariable Long id, Authentication auth) {
        return ResponseEntity.ok(taskService.getAuditLog(id, userId(auth)));
    }

    private Long userId(Authentication auth) {
        return (Long) auth.getPrincipal();
    }
}
