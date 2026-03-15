package com.taskmgmt.auth.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.filter.CommonsRequestLoggingFilter;

/**
 * Registers a CommonsRequestLoggingFilter that logs every incoming HTTP request.
 *
 * When the logger "org.springframework.web.filter.CommonsRequestLoggingFilter"
 * is set to DEBUG (see logback-spring.xml), each request produces two lines:
 *
 *   Before: POST /api/auth/login, client=127.0.0.1
 *   After:  POST /api/auth/login, client=127.0.0.1, payload=[{"email":"a@a.com",...}]
 *
 * This makes it easy to see which endpoints are being hit, from which IP,
 * and what payload they carry — without writing any custom interceptor.
 *
 * includePayload   → log the request body (useful for debugging auth issues)
 * maxPayloadLength → cap body logging at 2000 chars to avoid giant log lines
 * includeHeaders   → log Content-Type, Authorization (truncated by logback)
 * includeQueryString → log ?page=0&size=20 style query params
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
        filter.setIncludeHeaders(false);   // set true if you need to debug CORS/auth headers
        filter.setAfterMessagePrefix("REQUEST COMPLETED: ");
        filter.setBeforeMessagePrefix("REQUEST RECEIVED: ");
        return filter;
    }
}
