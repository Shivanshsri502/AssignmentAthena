package com.taskmgmt.auth.dto;

import java.time.Instant;

/**
 * Data Transfer Object representing a User's public profile info.
 * Notice what is MISSING from this record: The passwordHash. 
 * By using this DTO instead of returning the database Entity directly,
 * we guarantee we never accidentally leak passwords via our APIs.
 */
public record UserDto(Long id, String name, String email, Instant createdAt) {}
