package com.taskmgmt.auth;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * Entry point for the Authentication Microservice (Task Management System).
 *
 * <p>This service is responsible for:
 * <ul>
 *   <li>User registration and login</li>
 *   <li>Issuing JWT tokens for authenticated users</li>
 *   <li>Exposing user list (e.g. for task assignment dropdown in the task-service)</li>
 * </ul>
 *
 * <p>{@code @SpringBootApplication} combines:
 * <ul>
 *   <li>{@code @Configuration} – class can define beans</li>
 *   <li>{@code @EnableAutoConfiguration} – enable auto-configuration based on classpath</li>
 *   <li>{@code @ComponentScan} – scan {@code com.taskmgmt.auth} for components, services, controllers</li>
 * </ul>
 */
@SpringBootApplication
public class AuthServiceApplication {

    /**
     * Bootstraps the Spring Boot application: loads configuration, starts the embedded Tomcat
     * server (default port 8081), and initializes all beans (repositories, services, security, etc.).
     *
     * @param args optional command-line arguments (e.g. to override server port or profile)
     */
    public static void main(String[] args) {
        SpringApplication.run(AuthServiceApplication.class, args);
    }
}
