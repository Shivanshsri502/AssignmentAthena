package com.taskmgmt.task.entity;

/**
 * Lifecycle status of a task. Stored as string in the database (e.g. "IN_PROGRESS").
 * Used for filtering and display in the UI.
 */
public enum TaskStatus {
    /** Not yet started */
    TODO,
    /** Currently being worked on */
    IN_PROGRESS,
    /** Pending review */
    IN_REVIEW,
    /** Completed */
    DONE
}
