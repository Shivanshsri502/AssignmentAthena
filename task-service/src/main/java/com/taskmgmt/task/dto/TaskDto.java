package com.taskmgmt.task.dto;

import com.taskmgmt.task.entity.Priority;
import com.taskmgmt.task.entity.TaskStatus;

import java.time.Instant;

/**
 * Data Transfer Object for a Task.
 *
 * Comments are intentionally NOT embedded here.
 * Reason: comments are a paginated resource fetched separately via
 *   GET /api/tasks/{id}/comments?page=0&size=10
 *
 * Embedding all comments in every TaskDto would cause:
 *   1. N+1 queries on the task list endpoint (one extra SELECT per task).
 *   2. Large payloads when a task has hundreds of comments.
 *
 * The frontend task list page uses TaskDto for the table.
 * The frontend task detail page fetches TaskDto + paginated comments separately.
 */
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
        Instant updatedAt
) {}
