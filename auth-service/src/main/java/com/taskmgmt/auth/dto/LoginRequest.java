package com.taskmgmt.auth.dto;

import jakarta.validation.constraints.NotBlank;

/**
 * Data Transfer Object (DTO) for User Logins.
 * Maps the incoming JSON containing the email and password into a Java object.
 */
public record LoginRequest(
        @NotBlank(message = "Email is required") String email,
        @NotBlank(message = "Password is required") String password
) {}
