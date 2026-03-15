package com.taskmgmt.task.dto;

import java.time.Instant;

public record TaskAssignmentAuditDto(
        Long id,
        Long taskId,
        Long assigneeId,
        Long assignedById,
        Instant assignedAt,
        Instant unassignedAt
) {}
