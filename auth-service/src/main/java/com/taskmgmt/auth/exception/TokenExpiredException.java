package com.taskmgmt.auth.exception;

/**
 * Thrown when a refresh token is missing, expired, or not found in the database.
 * The GlobalExceptionHandler maps this to HTTP 401 so the frontend knows to redirect to /login.
 */
public class TokenExpiredException extends RuntimeException {
    public TokenExpiredException(String message) {
        super(message);
    }
}
