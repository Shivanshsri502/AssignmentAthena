package com.taskmgmt.task.dto;

import java.time.Instant;

public record ProjectDto(Long id, String name, String description, Long createdById, Instant createdAt) {}
