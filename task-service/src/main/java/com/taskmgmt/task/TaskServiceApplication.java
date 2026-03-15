package com.taskmgmt.task;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Entry point for the Task Microservice (Task Management System).
 *
 * <p>This service is responsible for:
 * <ul>
 *   <li>CRUD operations on projects (each project is owned by a user, identified by user ID from JWT)</li>
 *   <li>CRUD operations on tasks (tasks belong to a project; can be assigned to a user via assigneeId)</li>
 *   <li>Filtering tasks by status (TODO, IN_PROGRESS, IN_REVIEW, DONE) and priority (LOW, MEDIUM, HIGH, URGENT)</li>
 *   <li>Adding and listing comments on tasks</li>
 * </ul>
 *
 * <p>All endpoints (except health) require a valid JWT in the Authorization header. The user ID is
 * extracted from the token and used for ownership checks (e.g. only the project owner can see/edit its tasks).
 */
@SpringBootApplication
public class TaskServiceApplication {

    /**
     * Bootstraps the Spring Boot application and starts the embedded server on port 8082.
     *
     * @param args optional command-line arguments
     */
    public static void main(String[] args) {
        SpringApplication.run(TaskServiceApplication.class, args);
    }
}
