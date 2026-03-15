package com.taskmgmt.task.dto;

import com.taskmgmt.task.entity.Priority;
import com.taskmgmt.task.entity.TaskStatus;
import jakarta.validation.constraints.Size;

public record UpdateTaskRequest(
        @Size(max = 300) String title,
        @Size(max = 2000) String description,
        TaskStatus status,
        Priority priority,
        Long assigneeId,
        /** When true, removes the current assignee and closes the audit record. */
        Boolean unassign
) {}
