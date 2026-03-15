package com.taskmgmt.task.entity;

import jakarta.persistence.*;
import java.time.Instant;

/**
 * Immutable audit record created every time a task is assigned to a user.
 * When the assignee changes or the task is unassigned, unassignedAt is stamped.
 * Frontend resolves userId → name using the users list from auth-service.
 */
@Entity
@Table(name = "task_assignment_audit")
public class TaskAssignmentAudit {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "task_id", nullable = false)
    private Long taskId;

    @Column(name = "assignee_id", nullable = false)
    private Long assigneeId;

    @Column(name = "assigned_by_id", nullable = false)
    private Long assignedById;

    @Column(name = "assigned_at", nullable = false)
    private Instant assignedAt = Instant.now();

    /** Null while the task is still assigned to this user. Stamped when unassigned or reassigned. */
    @Column(name = "unassigned_at")
    private Instant unassignedAt;

    public Long getId() { return id; }
    public Long getTaskId() { return taskId; }
    public void setTaskId(Long taskId) { this.taskId = taskId; }
    public Long getAssigneeId() { return assigneeId; }
    public void setAssigneeId(Long assigneeId) { this.assigneeId = assigneeId; }
    public Long getAssignedById() { return assignedById; }
    public void setAssignedById(Long assignedById) { this.assignedById = assignedById; }
    public Instant getAssignedAt() { return assignedAt; }
    public Instant getUnassignedAt() { return unassignedAt; }
    public void setUnassignedAt(Instant unassignedAt) { this.unassignedAt = unassignedAt; }
}
