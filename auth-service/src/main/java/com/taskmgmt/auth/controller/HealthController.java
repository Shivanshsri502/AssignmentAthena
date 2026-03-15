package com.taskmgmt.auth.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Exposes a simple health-check endpoint for monitoring and load balancers.
 * This endpoint is intentionally left unsecured (see SecurityConfig) so that
 * external systems can ping the service without a JWT.
 * Returns a JSON body with status and service name for easy identification in multi-service setups.
 */
@RestController
public class HealthController {

    /**
     * GET /actuator/health - Returns the service health status.
     * Used by Docker healthchecks, Kubernetes probes, or monitoring tools to verify the auth-service is running.
     *
     * @return 200 OK with a body containing "status": "UP" and "service": "auth-service"
     */
    @GetMapping("/actuator/health")
    public ResponseEntity<Map<String, String>> health() {
        return ResponseEntity.ok(Map.of("status", "UP", "service", "auth-service"));
    }
}
