package com.taskmgmt.task.entity;

/**
 * Priority level of a task. Stored as string in the database.
 * Used for filtering and ordering in the UI.
 */
public enum Priority {
    LOW,
    MEDIUM,
    HIGH,
    URGENT
}
