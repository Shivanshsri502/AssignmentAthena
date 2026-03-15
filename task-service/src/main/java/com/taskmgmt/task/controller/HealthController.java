package com.taskmgmt.task.controller;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Health-check endpoint for the task-service. Left unsecured so monitoring tools
 * and load balancers can probe the service without a JWT.
 */
@RestController
public class HealthController {

    /** GET /actuator/health - Returns service status for Docker/Kubernetes or monitoring. */
    @GetMapping("/actuator/health")
    public ResponseEntity<Map<String, String>> health() {
        return ResponseEntity.ok(Map.of("status", "UP", "service", "task-service"));
    }
}
