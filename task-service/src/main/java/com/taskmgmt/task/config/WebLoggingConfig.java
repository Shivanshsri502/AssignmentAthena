package com.taskmgmt.task.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.filter.CommonsRequestLoggingFilter;

/**
 * Registers a CommonsRequestLoggingFilter that logs every incoming HTTP request.
 *
 * When "org.springframework.web.filter.CommonsRequestLoggingFilter" is DEBUG
 * (see logback-spring.xml), each request produces two log lines:
 *
 *   REQUEST RECEIVED:  GET /api/projects/1/tasks?page=0&size=20, client=127.0.0.1
 *   REQUEST COMPLETED: GET /api/projects/1/tasks?page=0&size=20, client=127.0.0.1
 *
 * Very useful for seeing which task/project endpoints are being hit and
 * debugging pagination, filter params, and JWT rejection issues.
 */
@Configuration
public class WebLoggingConfig {

    @Bean
    public CommonsRequestLoggingFilter requestLoggingFilter() {
        CommonsRequestLoggingFilter filter = new CommonsRequestLoggingFilter();
        filter.setIncludeClientInfo(true);
        filter.setIncludeQueryString(true);
        filter.setIncludePayload(true);
        filter.setMaxPayloadLength(2000);
        filter.setIncludeHeaders(false);
        filter.setAfterMessagePrefix("REQUEST COMPLETED: ");
        filter.setBeforeMessagePrefix("REQUEST RECEIVED: ");
        return filter;
    }
}
