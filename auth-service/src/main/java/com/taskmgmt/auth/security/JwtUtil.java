package com.taskmgmt.auth.security;

import io.jsonwebtoken.*;
import io.jsonwebtoken.security.Keys;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

import javax.crypto.SecretKey;
import java.nio.charset.StandardCharsets;
import java.util.Date;

/**
 * JWT utility — the "JWTService" component from the sequence diagram.
 *
 * Responsibilities:
 *   generateAccessToken   — short-lived JWT (15 min) used to authorize API calls.
 *   generateRefreshToken  — long-lived JWT (7 days) used only to obtain new access tokens.
 *   rotateRefreshToken    — conditional rotation: reuse if still young, replace past midpoint.
 *   validateToken         — verifies signature + expiry; returns true/false.
 *   extractEmail          — reads the "email" custom claim from a token.
 *   getUserIdFromToken    — reads the "sub" (subject) claim and parses it as a Long.
 *
 * Token structure (Base64URL-encoded):
 *   Header    : { "alg": "HS256" }
 *   Payload   : { "sub": "<userId>", "email": "<email>", "iat": <issued>, "exp": <expiry> }
 *   Signature : HMAC-SHA256(header + "." + payload, secretKey)
 */
@Component
public class JwtUtil {

    /** HMAC-SHA256 signing key derived from the configured secret string. */
    private final SecretKey key;

    private final long accessExpirationMs;
    private final long refreshExpirationMs;

    public JwtUtil(
            @Value("${jwt.secret}") String secret,
            @Value("${jwt.access-expiration-ms:900000}") long accessExpirationMs,
            @Value("${jwt.refresh-expiration-ms:604800000}") long refreshExpirationMs) {
        this.key                 = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
        this.accessExpirationMs  = accessExpirationMs;
        this.refreshExpirationMs = refreshExpirationMs;
    }

    // ── Token Generation ──────────────────────────────────────────────────────

    /** Generates a short-lived access token (default: 15 minutes). */
    public String generateAccessToken(Long userId, String email) {
        return buildToken(userId, email, accessExpirationMs);
    }

    /** Generates a long-lived refresh token (default: 7 days). */
    public String generateRefreshToken(Long userId, String email) {
        return buildToken(userId, email, refreshExpirationMs);
    }

    // ── Conditional Rotation ──────────────────────────────────────────────────

    /**
     * Decides whether to reuse the existing refresh token or issue a new one.
     *
     * Security concern with always-rotating:
     *   A stolen refresh token can be used in a loop — each /refresh call returns a new
     *   token, giving the attacker perpetual access with no natural expiry boundary.
     *
     * This method solves it with a midpoint rule:
     *
     *   ┌─────────────────────────────────────────────────────────────────────┐
     *   │  Token issued (T=0)          Midpoint (T+3.5d)       Expiry (T+7d) │
     *   │       │◄──── same token returned ────►│◄── new token issued ──►│   │
     *   └─────────────────────────────────────────────────────────────────────┘
     *
     *   • While remaining lifetime > half of total lifetime (3.5 days by default):
     *       Return the SAME token unchanged.
     *       → Stolen token still expires at the ORIGINAL deadline. No perpetual access.
     *
     *   • Once remaining lifetime ≤ half (token is "old"):
     *       Issue a fresh token with a new full-lifetime window.
     *       → Keeps the legitimate user logged in seamlessly.
     *       → New token is still bounded to ≤ refreshExpirationMs before the next rotation.
     *
     * @param oldToken  the raw refresh JWT the client just sent in
     * @param userId    user's DB primary key (used only if a new token must be generated)
     * @param email     user's email (used only if a new token must be generated)
     * @return the SAME oldToken string if still in the first half of its life;
     *         a brand-new refresh JWT string if past the midpoint
     */
    public String rotateRefreshToken(String oldToken, Long userId, String email) {
        Date expiry = parseClaims(oldToken).getExpiration();
        long remainingMs = expiry.getTime() - System.currentTimeMillis();

        if (remainingMs > refreshExpirationMs / 2) {
            // Token is still "young" — return it as-is so no new DB record is needed
            // and the attacker's copy cannot extend its own lifetime by refreshing.
            return oldToken;
        }

        // Token is past midpoint — issue a fresh one to keep the legitimate user alive.
        return generateRefreshToken(userId, email);
    }

    // ── Token Extraction ──────────────────────────────────────────────────────

    /**
     * Extracts the user ID from the token's "sub" claim.
     * The subject was set to String.valueOf(userId) during generation.
     */
    public Long getUserIdFromToken(String token) {
        String subject = parseClaims(token).getSubject();
        return Long.parseLong(subject);
    }

    /**
     * Extracts the email from the token's custom "email" claim.
     * Called by JwtAuthFilter to load the UserPrincipal via UserDetailsService.
     */
    public String extractEmail(String token) {
        return parseClaims(token).get("email", String.class);
    }

    // ── Token Validation ──────────────────────────────────────────────────────

    /**
     * Validates a token's cryptographic signature and expiry in one step.
     * Returns false for any failure (tampered payload, wrong key, expired).
     *
     * @param token the raw JWT string
     * @return true if valid and not expired; false otherwise
     */
    public boolean validateToken(String token) {
        try {
            parseClaims(token);
            return true;
        } catch (JwtException | IllegalArgumentException e) {
            return false;
        }
    }

    // ── Expiry helpers ─────────────────────────────────────────────────────────

    public long getAccessExpirationSeconds()  { return accessExpirationMs  / 1000; }
    public long getRefreshExpirationSeconds() { return refreshExpirationMs / 1000; }

    // ── Private helpers ────────────────────────────────────────────────────────

    private String buildToken(Long userId, String email, long expirationMs) {
        Date now    = new Date();
        Date expiry = new Date(now.getTime() + expirationMs);
        return Jwts.builder()
                .subject(String.valueOf(userId))
                .claim("email", email)
                .issuedAt(now)
                .expiration(expiry)
                .signWith(key)
                .compact();
    }

    /** Parses and signature-verifies the JWT, returning the Claims payload. */
    private Claims parseClaims(String token) {
        return Jwts.parser()
                .verifyWith(key)
                .build()
                .parseSignedClaims(token)
                .getPayload();
    }
}
