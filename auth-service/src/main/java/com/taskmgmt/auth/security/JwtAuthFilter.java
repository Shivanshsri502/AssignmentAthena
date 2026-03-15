package com.taskmgmt.auth.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.lang.NonNull;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.authentication.WebAuthenticationDetailsSource;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Collections;

/**
 * A security filter that intercepts every single incoming HTTP request.
 * Its exact job is to check if the incoming request contains a valid JWT token.
 * 
 * By extending OncePerRequestFilter, we guarantee that this filter executes 
 * exactly once per API call, immediately before the request reaches our Controllers.
 */
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    private static final String AUTHORIZATION_HEADER = "Authorization";
    private static final String BEARER_PREFIX = "Bearer ";

    private final JwtUtil jwtUtil;

    /**
     * Constructor Dependency Injection for our JwtUtil tool.
     * @param jwtUtil the utility class we use to parse and validate tokens.
     */
    public JwtAuthFilter(JwtUtil jwtUtil) {
        this.jwtUtil = jwtUtil;
    }

    /** Paths that must not require or validate any JWT (refresh sends token in body, not header). */
    private boolean isPublicAuthPath(String path) {
        if (path == null) return false;
        return path.endsWith("/api/auth/register") || path.endsWith("/api/auth/login")
                || path.endsWith("/api/auth/refresh");
    }

    /**
     * The core filtering logic. This method runs on every incoming request.
     */
    @Override
    protected void doFilterInternal(
            @NonNull HttpServletRequest request,
            @NonNull HttpServletResponse response,
            @NonNull FilterChain filterChain) throws ServletException, IOException {
        if (isPublicAuthPath(request.getRequestURI())) {
            filterChain.doFilter(request, response);
            return;
        }
        try {
            String token = extractToken(request);
            
            // Step 2: If a token exists AND it is cryptographically valid...
            if (StringUtils.hasText(token) && jwtUtil.validateToken(token)) {
                
                // Step 3: Extract the User ID from the valid token's payload
                Long userId = jwtUtil.getUserIdFromToken(token);
                
                // Step 4: Create an "Authentication Object" representing this confirmed user.
                UsernamePasswordAuthenticationToken auth =
                        new UsernamePasswordAuthenticationToken(userId, null, Collections.emptyList());
                
                // Attach the HTTP request details to the authentication object
                auth.setDetails(new WebAuthenticationDetailsSource().buildDetails(request));
                
                // Step 5: Save this authentication object into Spring's secure memory (SecurityContext).
                // Now, any deeper part of our app (like Controllers) knows exactly who is making the request.
                SecurityContextHolder.getContext().setAuthentication(auth);
            }
        } catch (Exception ignored) {
            // Invalid token (expired, malformed) - leave context empty.
            // The user will remain unauthenticated.
        }
        
        // Step 6: Proceed to the next filter in the chain.
        filterChain.doFilter(request, response);
    }

    /**
     * Helper method to rip the raw token string out of the HTTP Headers.
     * The standard format for placing tokens in headers is: 
     * Authorization: Bearer eyJhbGciOi...
     * 
     * @param request the HTTP request
     * @return the extracted raw token, or null if missing/incorrect format
     */
    private String extractToken(HttpServletRequest request) {
        String header = request.getHeader(AUTHORIZATION_HEADER);
        if (StringUtils.hasText(header) && header.startsWith(BEARER_PREFIX)) {
            return header.substring(BEARER_PREFIX.length()).trim();
        }
        return null;
    }
}
