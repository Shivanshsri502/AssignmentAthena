package com.taskmgmt.auth.security;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;

/**
 * The central command for Spring Security.
 * This class configures the firewall rules: which endpoints are public, which are protected,
 * how passwords should be scrambled, and disables stateful sessions in favor of JWTs.
 * 
 * @Configuration tells Spring that this class creates beans and configuration logic.
 * @EnableWebSecurity switches off default security and activates our custom security.
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private final JwtAuthFilter jwtAuthFilter;

    public SecurityConfig(JwtAuthFilter jwtAuthFilter) {
        this.jwtAuthFilter = jwtAuthFilter;
    }

    /**
     * Configures our security filter chain (the main firewall).
     * 
     * @param http the HttpSecurity builder object used to define policies
     * @return the built SecurityFilterChain managed by Spring
     * @throws Exception if configuration fails
     */
    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
                // Enable CORS (Cross-Origin Resource Sharing).
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))

                // Enforce "Stateless" sessions. Spring won't remember users between requests via cookies.
                .sessionManagement(session ->
                        session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                
                // Define Authorization rules (Who can access what URLs?)
                .authorizeHttpRequests(auth -> auth
                        // 1. PUBLIC Endpoints: Anyone can access these without a token.
                        .requestMatchers(
                                "/api/auth/register",
                                "/api/auth/login",
                                "/api/auth/refresh",
                                "/actuator/health"
                        ).permitAll()
                        // 2. PROTECTED Endpoints: All other URLs (e.g. /api/users, /api/users/me) require a valid JWT.
                        .anyRequest().authenticated())
                
                // Inject our custom JWT filter *before* Spring's default username/password filter.
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    /**
     * Configures the Password Encoder.
     * We use BCrypt (a strong hashing function) to encode user passwords.
     * @return an instance of BCryptPasswordEncoder
     */
    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    /**
     * Defines the CORS (Cross-Origin Resource Sharing) policy.
     * 
     * @return a configuration source telling Spring which external websites are allowed to make requests.
     */
    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        
        // Allow the React Frontend to talk to us.
        config.setAllowedOrigins(List.of("http://localhost:3000"));
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setAllowCredentials(true);
        
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
