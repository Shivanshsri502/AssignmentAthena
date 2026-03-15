package com.taskmgmt.task.repository;

import com.taskmgmt.task.entity.Project;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

/**
 * Spring Data JPA repository for the Project entity. Provides CRUD and custom queries.
 * All project operations are scoped by createdById (the owner from JWT).
 */
@Repository
public interface ProjectRepository extends JpaRepository<Project, Long> {

    /**
     * Returns all projects owned by the given user, newest first.
     * Used to list "My Projects" on the dashboard.
     */
    List<Project> findByCreatedByIdOrderByCreatedAtDesc(Long createdById);
}
