package com.taskmgmt.task.repository;

import com.taskmgmt.task.entity.Priority;
import com.taskmgmt.task.entity.Task;
import com.taskmgmt.task.entity.TaskStatus;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Spring Data JPA repository for the Task entity. Supports filtering by status and priority.
 */
@Repository
public interface TaskRepository extends JpaRepository<Task, Long> {

    /** All tasks in a project, newest first. */
    List<Task> findByProjectIdOrderByCreatedAtDesc(Long projectId);

    /**
     * A powerful custom JPQL query for dynamic filtering.
     * If 'status' is provided in the method call, it filters by status.
     * If 'status' is null, the "(:status IS NULL)" part is TRUE, which effectively
     * disables the status filter, returning all statuses.
     */
    /**
     * Paginated task list with optional status/priority filters.
     *
     * NULL parameters are treated as "no filter" — the JPQL (:x IS NULL OR ...)
     * trick makes the condition always-true when the caller passes null,
     * so the same query covers both filtered and unfiltered calls.
     *
     * Pageable carries page number, page size, and sort order.
     * Spring Data automatically appends LIMIT/OFFSET for the target DB.
     */
    @Query("SELECT t FROM Task t WHERE t.project.id = :projectId " +
           "AND (:status IS NULL OR t.status = :status) " +
           "AND (:priority IS NULL OR t.priority = :priority) " +
           "ORDER BY t.createdAt DESC")
    Page<Task> findByProjectIdAndFilters(
            @Param("projectId") Long projectId,
            @Param("status") TaskStatus status,
            @Param("priority") Priority priority,
            Pageable pageable);

    /** All tasks assigned to a given user (for "My Tasks" views). */
    List<Task> findByAssigneeIdOrderByCreatedAtDesc(Long assigneeId);
}
