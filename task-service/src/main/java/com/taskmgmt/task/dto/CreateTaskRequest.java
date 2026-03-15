package com.taskmgmt.task.dto;

import com.taskmgmt.task.entity.Priority;
import com.taskmgmt.task.entity.TaskStatus;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

public record CreateTaskRequest(
        @NotNull @Size(max = 300) String title,
        @Size(max = 2000) String description,
        TaskStatus status,
        Priority priority,
        Long assigneeId
) {
    public TaskStatus status() {
        return status != null ? status : TaskStatus.TODO;
    }

    public Priority priority() {
        return priority != null ? priority : Priority.MEDIUM;
    }
}
