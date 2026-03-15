package com.taskmgmt.task.entity;

/** Role of a user within a project. OWNER can manage members and delete the project; MEMBER can create tasks and comment. */
public enum MemberRole {
    OWNER,
    MEMBER
}
