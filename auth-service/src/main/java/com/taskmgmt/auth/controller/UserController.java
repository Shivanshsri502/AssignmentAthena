package com.taskmgmt.auth.controller;

import com.taskmgmt.auth.dto.UserDto;
import com.taskmgmt.auth.service.AuthService;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Controller for handling protected user data.
 * The endpoints in this class are protected by the JwtAuthFilter, so clients
 * must provide a valid Bearer token to access them.
 */
@RestController
@RequestMapping("/api/users")
public class UserController {

    private final AuthService authService;

    public UserController(AuthService authService) {
        this.authService = authService;
    }

    /**
     * Endpoint to fetch the currently logged-in user's profile: GET /api/users/me
     * 
     * @param authentication automatically injected by Spring Security. It contains 
     *                       the user details extracted by our JwtAuthFilter.
     */
    @GetMapping("/me")
    public ResponseEntity<UserDto> me(Authentication authentication) {
        // Our filter saved the strictly verified User ID into the principal
        Long userId = (Long) authentication.getPrincipal();
        
        // Fetch the profile from the database via the service.
        return authService.getCurrentUser(userId)
                .map(ResponseEntity::ok) // If user exists, return 200 OK
                .orElse(ResponseEntity.notFound().build()); // If not found, return 404
    }

    /**
     * GET /api/users - Returns all registered users (e.g. for assignee dropdown in task UI).
     */
    @GetMapping
    public ResponseEntity<List<UserDto>> listUsers() {
        return ResponseEntity.ok(authService.listUsers());
    }

    /** GET /api/users/:id - Returns one user by ID (e.g. for task-service to resolve assignee email). */
    @GetMapping("/{id}")
    public ResponseEntity<UserDto> getUserById(@PathVariable Long id) {
        return authService.getUserById(id).map(ResponseEntity::ok).orElse(ResponseEntity.notFound().build());
    }
}
