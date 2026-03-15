package com.taskmgmt.task.dto;

import java.time.Instant;

public record CommentDto(Long id, String content, Long authorId, Long taskId, Instant createdAt) {}
