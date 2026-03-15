package com.taskmgmt.task.entity;

import jakarta.persistence.*;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

/**
 * Represents a single piece of work in the database.
 * 
 * @Entity tells Spring this is a database table in disguise.
 * @Table defines the actual table name and improves database speed by creating Indexes.
 * Indexes make it extremely fast to look up tasks by project_id, status, etc.
 */
@Entity
@Table(name = "tasks", indexes = {
        @Index(columnList = "project_id"),
        @Index(columnList = "status"),
        @Index(columnList = "priority"),
        @Index(columnList = "assignee_id")
})
public class Task {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /**
     * The title of the task. 
     * @NotBlank ensures it cannot be empty text.
     * @Column enforced at the database level so the schema requires this column.
     */
    @NotBlank
    @Size(max = 300)
    @Column(nullable = false, length = 300)
    private String title;

    @Column(length = 2000)
    private String description;

    /**
     * The status (TODO, IN_PROGRESS, DONE).
     * @Enumerated(EnumType.STRING) saves the word "TODO" in the DB instead of a number '0'.
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private TaskStatus status = TaskStatus.TODO;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Priority priority = Priority.MEDIUM;

    /**
     * Relationship: Many tasks belong to one Project.
     * @ManyToOne defines the relationship.
     * @JoinColumn("project_id") tells JPA that this table has a column pointing to Projects.
     */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id", nullable = false)
    private Project project;

    /**
     * User ID from the Auth Service.
     * Note how we DO NOT use @ManyToOne(User) here, because the User entity lives 
     * in a completely different microservice and isn't in this database!
     */
    @Column(name = "created_by_id", nullable = false)
    private Long createdById;

    @Column(name = "assignee_id")
    private Long assigneeId;

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();

    private Instant updatedAt = Instant.now();

    /**
     * List of all comments attached to this task.
     * cascade = CascadeType.ALL means if we delete this Task, all its Comments die with it.
     */
    @OneToMany(mappedBy = "task", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Comment> comments = new ArrayList<>();

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getTitle() {
        return title;
    }

    public void setTitle(String title) {
        this.title = title;
    }

    public String getDescription() {
        return description;
    }

    public void setDescription(String description) {
        this.description = description;
    }

    public TaskStatus getStatus() {
        return status;
    }

    public void setStatus(TaskStatus status) {
        this.status = status;
    }

    public Priority getPriority() {
        return priority;
    }

    public void setPriority(Priority priority) {
        this.priority = priority;
    }

    public Project getProject() {
        return project;
    }

    public void setProject(Project project) {
        this.project = project;
    }

    public Long getCreatedById() {
        return createdById;
    }

    public void setCreatedById(Long createdById) {
        this.createdById = createdById;
    }

    public Long getAssigneeId() {
        return assigneeId;
    }

    public void setAssigneeId(Long assigneeId) {
        this.assigneeId = assigneeId;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }

    public List<Comment> getComments() {
        return comments;
    }

    public void setComments(List<Comment> comments) {
        this.comments = comments;
    }
}
