package com.taskmgmt.task.repository;

import com.taskmgmt.task.entity.TaskAssignmentAudit;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface TaskAssignmentAuditRepository extends JpaRepository<TaskAssignmentAudit, Long> {

    List<TaskAssignmentAudit> findByTaskIdOrderByAssignedAtDesc(Long taskId);

    /** Finds the open (still-active) assignment record for a task — the one with no unassignedAt. */
    @Query("SELECT a FROM TaskAssignmentAudit a WHERE a.taskId = :taskId AND a.unassignedAt IS NULL")
    Optional<TaskAssignmentAudit> findOpenByTaskId(Long taskId);
}
