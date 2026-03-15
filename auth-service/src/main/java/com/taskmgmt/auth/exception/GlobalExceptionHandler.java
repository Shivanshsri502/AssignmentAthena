package com.taskmgmt.auth.exception;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.Map;
import java.util.stream.Collectors;

/**
 * Central error handler for auth-service. All errors are returned as
 * JSON { "error": "...", "message": "..." } so the frontend can display them cleanly.
 *
 * Using both "error" and "message" keys ensures compatibility regardless of
 * which key the frontend reads.
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /**
     * Business-rule violations (e.g. "Email already registered", "Invalid email or password").
     * Returns 400 Bad Request so the frontend shows the message directly.
     */
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleBadRequest(IllegalArgumentException ex) {
        String msg = ex.getMessage() != null ? ex.getMessage() : "Bad request";
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(Map.of("error", msg, "message", msg));
    }

    /**
     * Expired or invalid refresh token: return 401 Unauthorized so the frontend knows
     * it must redirect to /login rather than show a generic error message.
     */
    @ExceptionHandler(com.taskmgmt.auth.exception.TokenExpiredException.class)
    public ResponseEntity<Map<String, String>> handleTokenExpired(com.taskmgmt.auth.exception.TokenExpiredException ex) {
        String msg = ex.getMessage() != null ? ex.getMessage() : "Token expired";
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(Map.of("error", msg, "message", msg));
    }

    /** Jakarta Validation failures (e.g. blank email field). */
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> handleValidation(MethodArgumentNotValidException ex) {
        String msg = ex.getBindingResult().getFieldErrors().stream()
                .map(e -> e.getField() + ": " + e.getDefaultMessage())
                .collect(Collectors.joining(", "));
        return ResponseEntity.status(HttpStatus.BAD_REQUEST)
                .body(Map.of("error", msg, "message", msg));
    }

    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Map<String, String>> handleDataAccess(DataAccessException ex) {
        log.error("Database error", ex);
        String msg = "Database error. Ensure PostgreSQL is running (docker compose up -d).";
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("error", msg, "message", msg));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Map<String, String>> handleAny(Exception ex) {
        log.error("Unhandled exception", ex);
        String msg = ex.getMessage() != null ? ex.getMessage() : "Internal server error";
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(Map.of("error", msg, "message", msg));
    }
}
