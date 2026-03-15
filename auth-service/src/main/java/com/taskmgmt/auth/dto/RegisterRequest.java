package com.taskmgmt.auth.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/**
 * Data Transfer Object (DTO) for User Registration.
 * A 'record' is a special Java class that is purely for holding immutable data.
 * The annotations here prevent bad data from ever reaching the Service layer.
 */
public record RegisterRequest(
        // Name must exist and be between 2 and 100 characters
        @NotBlank @Size(min = 2, max = 100) String name,
        
        // Email must not be empty and must be a valid email format
        @NotBlank @Email String email,
        
        // Password must exist and be at least 6 characters long
        @NotBlank @Size(min = 6, max = 100) String password
) {}
