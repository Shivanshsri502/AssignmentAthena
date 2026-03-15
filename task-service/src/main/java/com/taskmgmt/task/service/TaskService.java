package com.taskmgmt.task.service;

import com.taskmgmt.task.dto.*;
import com.taskmgmt.task.entity.Priority;
import com.taskmgmt.task.entity.Task;
import com.taskmgmt.task.entity.TaskAssignmentAudit;
import com.taskmgmt.task.entity.TaskStatus;
import com.taskmgmt.task.repository.ProjectRepository;
import com.taskmgmt.task.repository.TaskAssignmentAuditRepository;
import com.taskmgmt.task.repository.TaskRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;

/**
 * Business logic for Task CRUD and assignment audit tracking.
 *
 * Pagination strategy:
 *   listByProject → returns Page<TaskDto> so the frontend can request any page.
 *   Comments are NOT embedded in TaskDto — they are a separate paginated resource
 *   in CommentService/CommentController. This avoids N+1 queries on list calls.
 */
@Service
public class TaskService {

    private final TaskRepository taskRepository;
    private final ProjectRepository projectRepository;
    private final TaskAssignmentAuditRepository auditRepository;
    private final ProjectService projectService;

    public TaskService(TaskRepository taskRepository, ProjectRepository projectRepository,
                       TaskAssignmentAuditRepository auditRepository, ProjectService projectService) {
        this.taskRepository  = taskRepository;
        this.projectRepository = projectRepository;
        this.auditRepository = auditRepository;
        this.projectService  = projectService;
    }

    /**
     * Returns a paginated list of tasks for a project.
     *
     * Pagination is handled by Spring Data: the Pageable parameter carries
     * page number + size + sort, and the repository appends LIMIT/OFFSET automatically.
     *
     * @param projectId ID of the project to list tasks for
     * @param status    optional status filter (null = all statuses)
     * @param priority  optional priority filter (null = all priorities)
     * @param pageable  page number, size, sort (from controller request params)
     * @param userId    caller's ID — used for membership check
     * @return Page<TaskDto> containing content[], totalElements, totalPages, etc.
     */
    @Transactional(readOnly = true)
    public Page<TaskDto> listByProject(Long projectId, TaskStatus status,
                                       Priority priority, Pageable pageable, Long userId) {
        projectService.requireMembership(projectId, userId);
        return taskRepository.findByProjectIdAndFilters(projectId, status, priority, pageable)
                .map(this::toDto);
    }

    /**
     * Returns a single task by ID (no comments embedded — fetch separately).
     */
    @Transactional(readOnly = true)
    public TaskDto getById(Long id, Long userId) {
        Task task = taskRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Task not found"));
        projectService.requireMembership(task.getProject().getId(), userId);
        return toDto(task);
    }

    @Transactional
    public TaskDto create(Long projectId, CreateTaskRequest request, Long userId) {
        projectService.requireMembership(projectId, userId);
        var project = projectRepository.findById(projectId)
                .orElseThrow(() -> new IllegalArgumentException("Project not found"));

        Task task = new Task();
        task.setTitle(request.title());
        task.setDescription(request.description());
        task.setStatus(request.status()   != null ? request.status()   : TaskStatus.TODO);
        task.setPriority(request.priority() != null ? request.priority() : Priority.MEDIUM);
        task.setProject(project);
        task.setCreatedById(userId);
        task.setAssigneeId(request.assigneeId());
        task = taskRepository.save(task);

        if (request.assigneeId() != null) {
            createAuditRecord(task.getId(), request.assigneeId(), userId);
        }
        return toDto(task);
    }

    @Transactional
    public TaskDto update(Long id, UpdateTaskRequest request, Long userId) {
        Task task = taskRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Task not found"));
        projectService.requireMembership(task.getProject().getId(), userId);

        if (request.title()       != null) task.setTitle(request.title());
        if (request.description() != null) task.setDescription(request.description());
        if (request.status()      != null) task.setStatus(request.status());
        if (request.priority()    != null) task.setPriority(request.priority());

        // Assignee change: close the current open audit record, open a new one
        if (request.unassign() != null && request.unassign()) {
            closeOpenAudit(task.getId());
            task.setAssigneeId(null);
        } else if (request.assigneeId() != null && !request.assigneeId().equals(task.getAssigneeId())) {
            closeOpenAudit(task.getId());
            task.setAssigneeId(request.assigneeId());
            createAuditRecord(task.getId(), request.assigneeId(), userId);
        }

        task.setUpdatedAt(Instant.now());
        return toDto(taskRepository.save(task));
    }

    @Transactional
    public void delete(Long id, Long userId) {
        Task task = taskRepository.findById(id)
                .orElseThrow(() -> new IllegalArgumentException("Task not found"));
        projectService.requireMembership(task.getProject().getId(), userId);
        taskRepository.delete(task);
    }

    @Transactional(readOnly = true)
    public List<TaskAssignmentAuditDto> getAuditLog(Long taskId, Long userId) {
        Task task = taskRepository.findById(taskId)
                .orElseThrow(() -> new IllegalArgumentException("Task not found"));
        projectService.requireMembership(task.getProject().getId(), userId);
        return auditRepository.findByTaskIdOrderByAssignedAtDesc(taskId)
                .stream().map(a -> new TaskAssignmentAuditDto(
                        a.getId(), a.getTaskId(), a.getAssigneeId(),
                        a.getAssignedById(), a.getAssignedAt(), a.getUnassignedAt()))
                .toList();
    }

    // ── Audit helpers ──────────────────────────────────────────────────────────

    private void createAuditRecord(Long taskId, Long assigneeId, Long assignedById) {
        TaskAssignmentAudit audit = new TaskAssignmentAudit();
        audit.setTaskId(taskId);
        audit.setAssigneeId(assigneeId);
        audit.setAssignedById(assignedById);
        auditRepository.save(audit);
    }

    private void closeOpenAudit(Long taskId) {
        auditRepository.findOpenByTaskId(taskId).ifPresent(a -> {
            a.setUnassignedAt(Instant.now());
            auditRepository.save(a);
        });
    }

    /**
     * Maps a Task entity to a TaskDto.
     * Comments are NOT included — they are fetched separately via the paginated
     * GET /api/tasks/{id}/comments endpoint.
     */
    private TaskDto toDto(Task t) {
        return new TaskDto(
                t.getId(), t.getTitle(), t.getDescription(),
                t.getStatus(), t.getPriority(),
                t.getProject().getId(), t.getCreatedById(), t.getAssigneeId(),
                t.getCreatedAt(), t.getUpdatedAt()
        );
    }
}
