package com.taskmgmt.task.dto;

import com.taskmgmt.task.entity.MemberRole;
import java.time.Instant;

public record ProjectMemberDto(Long userId, MemberRole role, Instant joinedAt) {}
