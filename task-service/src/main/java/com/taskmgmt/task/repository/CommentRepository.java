package com.taskmgmt.task.repository;

import com.taskmgmt.task.entity.Comment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Spring Data JPA repository for Comment entities. Comments are always loaded via Task
 * (e.g. task.getComments()); this repository supports direct lookup by task if needed.
 */
@Repository
public interface CommentRepository extends JpaRepository<Comment, Long> {

    /** Paginated comments for a task, newest first. */
    org.springframework.data.domain.Page<Comment> findByTaskIdOrderByCreatedAtDesc(Long taskId, org.springframework.data.domain.Pageable pageable);
}
