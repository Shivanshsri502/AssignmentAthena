# Auth Service — Comprehensive Technical Document

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [High-Level Design (HLD)](#2-high-level-design-hld)
3. [Low-Level Design (LLD)](#3-low-level-design-lld)
4. [Database Schema & Design](#4-database-schema--design)
5. [JWT & Token Architecture](#5-jwt--token-architecture)
6. [Security Layer — Deep Dive](#6-security-layer--deep-dive)
7. [API Reference](#7-api-reference)
8. [Service Layer — Business Logic](#8-service-layer--business-logic)
9. [Design Patterns Used](#9-design-patterns-used)
10. [Configuration & Environment](#10-configuration--environment)
11. [Error Handling Strategy](#11-error-handling-strategy)
12. [How Everything Connects](#12-how-everything-connects)

---

## 1. System Overview

The **Auth Service** is a standalone Spring Boot microservice responsible for:

| Responsibility | Description |
|---|---|
| **User Registration** | Accept name/email/password, hash the password, persist the user |
| **User Login** | Verify credentials, issue JWT access + refresh token pair |
| **Token Refresh** | Exchange a valid refresh token for a brand-new access + refresh pair (rotation) |
| **User Lookup** | Serve `/api/users/me` (who am I?) and `/api/users` (list all users) |
| **Token Validation** | Every token the Task Service receives was signed here using a shared secret |

**Tech stack:**
- Java 17, Spring Boot 3.2.0
- Spring Security (JWT-based, stateless)
- Spring Data JPA + Hibernate
- PostgreSQL 15 (dedicated `auth_db` database)
- Gradle build system
- Port: **8081**

---

## 2. High-Level Design (HLD)

### 2.1 Microservice Architecture Context

```
┌──────────────────────────────────────────────────────────────┐
│                        CLIENT (Browser)                      │
│                React + Redux + Ant Design (port 3000)        │
└─────────────────────────┬───────────────┬────────────────────┘
                          │               │
              POST /api/auth/*    GET /api/users/*
                          │               │
┌─────────────────────────▼───────────────▼────────────────────┐
│                     AUTH SERVICE  (port 8081)                │
│                                                              │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────┐  │
│  │AuthController│  │UserController│  │ SecurityConfig      │  │
│  └──────┬──────┘  └──────┬──────┘  └─────────────────────┘  │
│         │                │                                   │
│  ┌──────▼────────────────▼──────────────────────────────┐    │
│  │                    AuthService                        │    │
│  └──────────────────────┬───────────────────────────────┘    │
│                         │                                    │
│       ┌─────────────────┼─────────────────┐                 │
│       ▼                 ▼                 ▼                 │
│  UserRepository   RefreshTokenRepo    JwtUtil               │
│       │                 │                                   │
└───────┼─────────────────┼───────────────────────────────────┘
        │                 │
        ▼                 ▼
┌──────────────────────────────────┐
│   PostgreSQL: auth_db            │
│   Tables: users, refresh_tokens  │
└──────────────────────────────────┘
```

### 2.2 Why a Separate Auth Microservice?

- **Single Responsibility**: Only auth-service knows passwords; task-service never touches credential data
- **Shared JWT secret**: Both services use the same HS256 secret key, so task-service can independently validate tokens without calling auth-service on every request
- **Scalability**: Auth service can be scaled independently from task service
- **Isolation**: A security breach in task-service does not expose user passwords

### 2.3 Token Flow (Big Picture)

```
Browser                     Auth Service                Task Service
  │                              │                           │
  │─── POST /api/auth/login ────►│                           │
  │◄── { accessToken (15min),    │                           │
  │      refreshToken (7 days) }─│                           │
  │                              │                           │
  │─── GET /api/tasks (with AT) ─┼──────────────────────────►│
  │                              │  (task-service validates   │
  │                              │   signature using shared   │
  │                              │   JWT secret, no HTTP call)│
  │◄─────────────────────────────┼─── 200 OK ────────────────│
  │                              │                           │
  │  [AT expires after 15 min]   │                           │
  │                              │                           │
  │─── GET /api/tasks (with AT) ─┼──────────────────────────►│
  │◄─────────────────────────────┼─── 401 Unauthorized ──────│
  │                              │                           │
  │─── POST /api/auth/refresh ──►│                           │
  │     { refreshToken }         │                           │
  │◄── { new AT, new RT } ───────│                           │
  │                              │                           │
  │─── Retry with new AT ────────┼──────────────────────────►│
  │◄─────────────────────────────┼─── 200 OK ────────────────│
```

---

## 3. Low-Level Design (LLD)

### 3.1 Package Structure

```
com.taskmgmt.auth
├── AuthServiceApplication.java        ← Spring Boot entry point
├── controller/
│   ├── AuthController.java            ← POST /register, /login, /refresh
│   ├── UserController.java            ← GET /api/users, /me, /:id
│   └── HealthController.java          ← GET /actuator/health
├── service/
│   └── AuthService.java               ← All business logic
├── security/
│   ├── JwtUtil.java                   ← Token generation & validation
│   ├── JwtAuthFilter.java             ← Per-request token interceptor
│   └── SecurityConfig.java            ← Security rules + CORS + beans
├── entity/
│   ├── User.java                      ← users table JPA entity
│   └── RefreshToken.java              ← refresh_tokens table JPA entity
├── repository/
│   ├── UserRepository.java            ← Spring Data JPA for users
│   └── RefreshTokenRepository.java    ← Spring Data JPA for refresh tokens
├── dto/
│   ├── LoginRequest.java              ← { email, password }
│   ├── RegisterRequest.java           ← { name, email, password }
│   ├── RefreshRequest.java            ← { refreshToken }
│   ├── AuthResponse.java              ← { accessToken, refreshToken, type, expiresIn, user }
│   └── UserDto.java                   ← { id, name, email, createdAt }
└── exception/
    ├── TokenExpiredException.java     ← Custom: thrown when refresh token is invalid
    └── GlobalExceptionHandler.java    ← Maps exceptions to HTTP error responses
```

### 3.2 Request Lifecycle

```
HTTP Request
     │
     ▼
[Spring DispatcherServlet]
     │
     ▼
[JwtAuthFilter] ──► Public path? ──YES──► Skip, pass through
     │                                         │
     NO                                        │
     │                                         │
     ▼                                         │
Extract "Authorization: Bearer <token>"        │
     │                                         │
     ▼                                         │
JwtUtil.validateToken(token)                   │
     │                                         │
  VALID──► Extract userId from claims          │
     │     Create UsernamePasswordAuthToken    │
     │     Set into SecurityContextHolder      │
     │                                         │
  INVALID──► Leave context empty              │
     │       (will result in 403 if            │
     │        endpoint requires auth)          │
     │                                         │
     ▼                                         │
[AuthController / UserController] ◄────────────┘
     │
     ▼
[AuthService] ── business logic
     │
     ▼
[UserRepository / RefreshTokenRepository] ── DB queries
     │
     ▼
[PostgreSQL auth_db]
```

### 3.3 Class Interaction Diagram

```
AuthController
    calls──► AuthService.register()
             │── userRepo.existsByEmail()
             │── passwordEncoder.encode()
             │── userRepo.save()
             │── jwtUtil.generateAccessToken()
             │── jwtUtil.generateRefreshToken()
             └── refreshTokenRepo.save(hash)

             AuthService.login()
             │── userRepo.findByEmail()
             │── passwordEncoder.matches()
             │── refreshTokenRepo.deleteByUserId()  ← invalidate old tokens
             │── jwtUtil.generateAccessToken()
             │── jwtUtil.generateRefreshToken()
             └── refreshTokenRepo.save(hash)

             AuthService.refresh()
             │── jwtUtil.validateToken()
             │── jwtUtil.getUserIdFromToken()
             │── SHA-256(rawToken) ← hash it
             │── refreshTokenRepo.findByTokenHash()
             │── check expiresAt < now
             │── refreshTokenRepo.delete(stored)    ← rotation: old token consumed
             │── jwtUtil.generateAccessToken()
             │── jwtUtil.generateRefreshToken()
             └── refreshTokenRepo.save(newHash)
```

---

## 4. Database Schema & Design

### 4.1 Entity-Relationship Diagram

```
┌────────────────────────────────────┐
│              users                 │
├────────────────────────────────────┤
│ id           BIGSERIAL PRIMARY KEY │
│ name         VARCHAR(100) NOT NULL │
│ email        VARCHAR(255) UNIQUE   │
│ password_hash VARCHAR(255) NOT NULL│
│ created_at   TIMESTAMPTZ NOT NULL  │
└─────────────────┬──────────────────┘
                  │ (1 user has many refresh tokens)
                  │ userId FK (logical, not enforced by JPA here)
                  ▼
┌────────────────────────────────────┐
│          refresh_tokens            │
├────────────────────────────────────┤
│ id           BIGSERIAL PRIMARY KEY │
│ user_id      BIGINT NOT NULL       │ ◄── INDEX (fast lookup by user)
│ token_hash   VARCHAR(512) UNIQUE   │ ◄── SHA-256 hash, never raw token
│ expires_at   TIMESTAMPTZ NOT NULL  │
│ created_at   TIMESTAMPTZ DEFAULT NOW│
└────────────────────────────────────┘
```

### 4.2 `users` Table

| Column | Type | Constraints | Purpose |
|---|---|---|---|
| `id` | BIGSERIAL | PRIMARY KEY | Auto-generated unique ID, used in JWT subject |
| `name` | VARCHAR(100) | NOT NULL | Display name |
| `email` | VARCHAR(255) | NOT NULL, UNIQUE | Login identifier; indexed for fast lookup |
| `password_hash` | VARCHAR(255) | NOT NULL | BCrypt hash, never raw password |
| `created_at` | TIMESTAMPTZ | NOT NULL, no update | Immutable creation timestamp |

**Why BCrypt?** BCrypt is a slow, adaptive hashing algorithm. It applies a cost factor (default 10 rounds = 2^10 = 1024 iterations), making brute-force attacks computationally expensive even if the database is stolen.

### 4.3 `refresh_tokens` Table

| Column | Type | Constraints | Purpose |
|---|---|---|---|
| `id` | BIGSERIAL | PRIMARY KEY | Auto ID |
| `user_id` | BIGINT | NOT NULL, INDEX | Links to user; allows deleting all tokens for a user on login |
| `token_hash` | VARCHAR(512) | UNIQUE | SHA-256 hex of the raw refresh token; never stored raw |
| `expires_at` | TIMESTAMPTZ | NOT NULL | Double validation — DB-level expiry check in addition to JWT |
| `created_at` | TIMESTAMPTZ | DEFAULT NOW | Audit trail |

**Why store a hash, not the raw token?** If the database is compromised, attackers get only hashes. Since the original token was a signed JWT (256+ bit entropy), reversing the hash is infeasible.

### 4.4 Why Two Layers of Expiry Validation?

```
Refresh Token Validation = JWT signature check (JwtUtil.validateToken)
                         + DB lookup (token must exist in refresh_tokens)
                         + DB expiry check (expiresAt must be in future)
```

- JWT is stateless: once issued, you cannot revoke it before expiry without a server-side state store
- The `refresh_tokens` table **is** that state store
- Calling `refreshTokenRepo.deleteByUserId()` at login invalidates ALL previous sessions (single-session guarantee)
- Token rotation (delete old + save new on each refresh) limits the window of a stolen token

---

## 5. JWT & Token Architecture

### 5.1 JWT Structure

A JWT has three Base64URL-encoded parts separated by dots:

```
eyJhbGciOiJIUzI1NiJ9          ← HEADER  { "alg": "HS256" }
.
eyJzdWIiOiIxMjMiLCJlbWFpbCI6  ← PAYLOAD { "sub": "42", "email": "user@x.com",
InVzZXJAeC5jb20iLCJpYXQiOj       "iat": 1710000000, "exp": 1710000900 }
E3MTAwMDAwMDAsImV4cCI6MTcxM...
.
SflKxwRJSMeKKF2QT4fwpMeJf...   ← SIGNATURE = HMAC-SHA256(header + "." + payload, secret)
```

### 5.2 Token Types

| Property | Access Token | Refresh Token |
|---|---|---|
| **Expiry** | 15 minutes (900,000 ms) | 7 days (604,800,000 ms) |
| **Purpose** | Authorize API calls | Obtain new access tokens |
| **Stored where** | Browser memory (tokenStore.js) | Browser localStorage + DB hash |
| **Sent in** | `Authorization: Bearer` header | Request body of `/api/auth/refresh` |
| **Revocable?** | No (stateless) | Yes (delete from DB) |

### 5.3 Token Generation — Code Walkthrough

```java
// In JwtUtil.java

private String buildToken(Long userId, String email, long expirationMs) {
    Date now    = new Date();
    Date expiry = new Date(now.getTime() + expirationMs);

    return Jwts.builder()
        .subject(String.valueOf(userId))  // "sub" claim = user ID (for lookup)
        .claim("email", email)            // custom claim (for display, debugging)
        .issuedAt(now)                    // "iat" = issued-at timestamp
        .expiration(expiry)              // "exp" = expiry timestamp
        .signWith(key)                    // HMAC-SHA256 with the 256-bit secret key
        .compact();                       // produce the final string
}
```

**Key construction:**
```java
// The raw string secret is converted to a SecretKey using HMAC-SHA256
this.key = Keys.hmacShaKeyFor(secret.getBytes(StandardCharsets.UTF_8));
// This ensures the key is exactly 256 bits even if the string is longer
```

### 5.4 Token Validation — Code Walkthrough

```java
public boolean validateToken(String token) {
    try {
        // parseSignedClaims does THREE things simultaneously:
        // 1. Decodes the Base64 header and payload
        // 2. Re-computes HMAC-SHA256 and compares to the signature
        // 3. Checks that exp (expiry) > now
        Jwts.parser().verifyWith(key).build().parseSignedClaims(token);
        return true;
    } catch (JwtException | IllegalArgumentException e) {
        return false;  // expired, tampered, or malformed
    }
}
```

### 5.5 Refresh Token Rotation

Each refresh consumes the old token and mints a new pair:

```
Before refresh:      DB has { hash(RT_1), expiresAt: T+7days }
                     Browser has AT_1 (expired) + RT_1

Refresh call:        POST /api/auth/refresh  { refreshToken: RT_1 }
                     ├── validateToken(RT_1)  ✓ JWT valid
                     ├── findByTokenHash(SHA256(RT_1)) ✓ Found
                     ├── expiresAt > now ✓
                     ├── DELETE { hash(RT_1) }   ← old token consumed
                     ├── generateAccessToken()   → AT_2
                     └── generateRefreshToken()  → RT_2
                         └── save { hash(RT_2), expiresAt: T+7days }

After refresh:       DB has { hash(RT_2), expiresAt: T+7days }
                     Browser has AT_2 (fresh 15min) + RT_2
```

If RT_1 is stolen and an attacker tries to use it after the legitimate user already refreshed:
- RT_1 was deleted from DB → `findByTokenHash` returns empty → `TokenExpiredException` (401)

---

## 6. Security Layer — Deep Dive

### 6.1 JwtAuthFilter

`JwtAuthFilter` extends `OncePerRequestFilter`, a Spring class that guarantees the filter runs **exactly once per HTTP request** (Spring's chain can otherwise call filters multiple times for async or forward dispatches).

**Execution order in Spring Security filter chain:**

```
Incoming Request
      │
      ▼
CorsFilter                 ← handles OPTIONS preflight
      │
      ▼
SecurityContextPersistenceFilter
      │
      ▼
JwtAuthFilter  ◄──── OUR CUSTOM FILTER (runs before UsernamePasswordAuthFilter)
      │
      ├── isPublicAuthPath? ──YES──► skip JWT check
      │
      NO
      │
      ▼
  Extract "Bearer <token>" from header
      │
      ▼
  jwtUtil.validateToken(token)
      │
      ├── VALID ──► Extract userId
      │            Create UsernamePasswordAuthenticationToken(userId, null, [])
      │            SecurityContextHolder.getContext().setAuthentication(auth)
      │
      └── INVALID ──► Context stays null
                      (protected endpoints will respond 403)
      │
      ▼
UsernamePasswordAuthenticationFilter  ← default, but has no effect (we bypass it)
      │
      ▼
ExceptionTranslationFilter
      │
      ▼
FilterSecurityInterceptor  ← enforces .authorizeHttpRequests() rules
      │
      ▼
Controller method
```

### 6.2 Why Skip Public Paths at Filter Level?

Without the public-path bypass:
1. Browser sends `POST /api/auth/refresh` with an expired `Authorization` header (some clients do this)
2. Filter sees expired token → leaves context empty
3. Spring Security's `FilterSecurityInterceptor` sees `/api/auth/refresh` is `.permitAll()`
4. BUT if the filter tried to parse the token and had already set an error state, or threw, the chain could break

The bypass ensures the refresh endpoint (and register/login) are completely clean — no token parsing attempted even if one is present in the header.

### 6.3 SecurityConfig — Rules Summary

```java
.authorizeHttpRequests(auth -> auth
    .requestMatchers(
        "/api/auth/register",   // ← Public: no token needed
        "/api/auth/login",      // ← Public
        "/api/auth/refresh",    // ← Public (refresh token in body, not header)
        "/actuator/health"      // ← Public: for Docker healthchecks
    ).permitAll()
    .anyRequest().authenticated()  // Everything else REQUIRES a valid JWT
)
```

### 6.4 CORS Configuration

```java
config.setAllowedOrigins(List.of("http://localhost:3000"));   // React dev server
config.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
config.setAllowedHeaders(List.of("*"));  // Allow Authorization header
config.setAllowCredentials(true);        // Allow cookies (if ever needed)
```

**Why CORS matters:** Browsers block cross-origin requests by default. The React app runs on `localhost:3000` but calls `localhost:8081` — a different port = different origin. Without CORS headers, the browser will reject all responses.

### 6.5 BCrypt Password Hashing

BCrypt is configured with Spring's default cost factor (10):

```
Raw password: "mypassword123"
BCrypt hash:  "$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"
```

- The `$2a$` prefix identifies the BCrypt variant
- `$10$` is the cost factor (2^10 = 1024 rounds of hashing)
- The rest is 22 chars of salt + 31 chars of hash

**Verification:** `passwordEncoder.matches(rawPassword, storedHash)` re-hashes the raw password with the same embedded salt and compares.

---

## 7. API Reference

### `POST /api/auth/register`

**Request:**
```json
{ "name": "Alice", "email": "alice@example.com", "password": "secret123" }
```

**Response (200):**
```json
{
  "accessToken": "eyJhbGci...",
  "refreshToken": "eyJhbGci...",
  "type": "Bearer",
  "expiresIn": 900,
  "user": { "id": 1, "name": "Alice", "email": "alice@example.com", "createdAt": "2026-03-12T..." }
}
```

**Validation:**
- `name`: 2–100 chars, not blank
- `email`: valid email format
- `password`: not blank

### `POST /api/auth/login`

**Request:**
```json
{ "email": "alice@example.com", "password": "secret123" }
```

**Response (200):** Same shape as register.

**Business logic:**
1. Look up user by email → 400 if not found (deliberately vague message)
2. BCrypt compare → 400 if wrong (same vague message — prevents user enumeration)
3. Delete ALL existing refresh tokens for this user (single-session enforcement)
4. Issue new pair

### `POST /api/auth/refresh`

**Request:**
```json
{ "refreshToken": "eyJhbGci..." }
```

**Response (200):** Same shape as login/register (new token pair).

**Failure (401):**
```json
{ "error": "Refresh token not found. Please log in again.", "message": "..." }
```

### `GET /api/users/me` *(Protected)*

**Headers:** `Authorization: Bearer <accessToken>`

**Response (200):**
```json
{ "id": 1, "name": "Alice", "email": "alice@example.com", "createdAt": "2026-03-12T..." }
```

### `GET /api/users` *(Protected)*

Returns all registered users sorted by name. Used by the frontend's "Add assignee" dropdown.

### `GET /api/users/{id}` *(Protected)*

Returns one user by ID.

---

## 8. Service Layer — Business Logic

### 8.1 `AuthService` Responsibilities

`AuthService` is annotated with `@Service`, making it a Spring-managed singleton. It wires together:

- `UserRepository` — DB reads/writes for users
- `RefreshTokenRepository` — DB reads/writes for refresh tokens
- `PasswordEncoder` — BCrypt encode/verify
- `JwtUtil` — generate and validate tokens

### 8.2 SHA-256 Token Hashing

```java
private static String hashToken(String token) {
    MessageDigest md = MessageDigest.getInstance("SHA-256");
    byte[] digest = md.digest(token.getBytes(StandardCharsets.UTF_8));
    StringBuilder sb = new StringBuilder();
    for (byte b : digest) sb.append(String.format("%02x", b));
    return sb.toString();  // 64-character hex string
}
```

This produces a deterministic 64-char hex string. The same raw token always produces the same hash, so we can `findByTokenHash()` later.

### 8.3 Transaction Boundaries

- `register()`, `login()`, `refresh()` are all `@Transactional`
- If any DB operation fails (e.g., saving the new refresh token), the entire method rolls back atomically
- Read-only methods (`listUsers`, `getCurrentUser`) use `@Transactional(readOnly = true)` — this tells Hibernate to skip dirty-checking, improving performance

---

## 9. Design Patterns Used

### 9.1 Repository Pattern (Spring Data JPA)

```java
public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmail(String email);
    boolean existsByEmail(String email);
    List<User> findAllByOrderByNameAsc();
}
```

Spring generates the implementation at runtime by parsing method names:
- `findByEmail` → `SELECT * FROM users WHERE email = ?`
- `findAllByOrderByNameAsc` → `SELECT * FROM users ORDER BY name ASC`

No SQL written, no boilerplate class. This is the **Repository Pattern** — a clean abstraction over the data store.

### 9.2 DTO Pattern (Data Transfer Object)

The `User` entity has a `passwordHash` field. We never return it to the client. `UserDto` is a safe, read-only projection:

```java
public record UserDto(Long id, String name, String email, Instant createdAt) {}
```

Java `record` automatically generates constructor, getters, `equals`, `hashCode`, and `toString`.

### 9.3 Filter Chain Pattern (Chain of Responsibility)

Spring Security's filter chain is a classic **Chain of Responsibility** — each filter processes the request, optionally short-circuits or passes it down. `JwtAuthFilter` slots in before the default authentication filter.

### 9.4 Template Method Pattern (OncePerRequestFilter)

`OncePerRequestFilter` defines the algorithm skeleton. Our `JwtAuthFilter` only implements `doFilterInternal()` — the template handles the "call exactly once" guarantee.

### 9.5 Factory / Builder Pattern (JWT)

```java
Jwts.builder()            // Builder pattern
    .subject(...)
    .claim(...)
    .issuedAt(...)
    .expiration(...)
    .signWith(key)
    .compact();            // produces final JWT string
```

`Jwts.parser().verifyWith(key).build()` is the **Builder + Factory** combination for the parser.

---

## 10. Configuration & Environment

### 10.1 `application.yml` Key Settings

| Property | Default | Purpose |
|---|---|---|
| `server.port` | 8081 | Auth service HTTP port |
| `spring.datasource.url` | `localhost:5432/auth_db` | PostgreSQL JDBC URL |
| `spring.jpa.hibernate.ddl-auto` | `update` | Auto-create/alter tables on start |
| `jwt.secret` | (256-bit string) | HS256 signing key — **must match task-service** |
| `jwt.access-expiration-ms` | 900000 (15 min) | Access token TTL |
| `jwt.refresh-expiration-ms` | 604800000 (7 days) | Refresh token TTL |

### 10.2 Environment Variable Overrides

| Env Var | Overrides |
|---|---|
| `POSTGRES_HOST` | datasource URL host |
| `POSTGRES_PORT` | datasource URL port |
| `POSTGRES_USER` | DB username |
| `POSTGRES_PASSWORD` | DB password |
| `JWT_SECRET` | JWT signing key |
| `SERVER_PORT` | HTTP server port |

### 10.3 HikariCP Connection Pool

```yaml
hikari:
  maximum-pool-size: 10
```

HikariCP maintains a pool of up to 10 open database connections. This avoids the overhead of opening a new TCP connection on every request (connections take ~50–100ms to establish). The pool returns already-open connections in microseconds.

---

## 11. Error Handling Strategy

### 11.1 `GlobalExceptionHandler`

`@RestControllerAdvice` makes this class intercept all exceptions thrown from controllers and services before Spring converts them to a generic 500 response.

```java
@ExceptionHandler(IllegalArgumentException.class)
→ HTTP 400 Bad Request
   Body: { "error": "message", "message": "message" }

@ExceptionHandler(TokenExpiredException.class)
→ HTTP 401 Unauthorized
   Body: { "error": "Refresh token expired...", "message": "..." }

@ExceptionHandler(MethodArgumentNotValidException.class)
→ HTTP 400 Bad Request
   Body: { "error": "email: must be a well-formed email address", "message": "..." }

@ExceptionHandler(Exception.class)
→ HTTP 500 Internal Server Error
   Body: { "error": "Internal server error", "message": "Internal server error" }
```

Both `error` and `message` keys are present in every error response so the frontend can handle either field.

### 11.2 `TokenExpiredException`

```java
public class TokenExpiredException extends RuntimeException {
    public TokenExpiredException(String message) { super(message); }
}
```

This custom unchecked exception signals an unrecoverable session state. The `GlobalExceptionHandler` maps it to HTTP 401, which the frontend's `authenticatedRequest()` intercepts to redirect to login.

---

## 12. How Everything Connects

### 12.1 Full Registration Flow

```
1. Browser POSTs { name, email, password } to /api/auth/register

2. JwtAuthFilter.doFilterInternal()
   └── isPublicAuthPath("/api/auth/register") → true → skip token check

3. AuthController.register()
   └── @Valid validates the RegisterRequest bean
   └── calls authService.register()

4. AuthService.register()
   a. userRepository.existsByEmail() → false (new user, OK)
   b. passwordEncoder.encode(password) → BCrypt hash
   c. userRepository.save(newUser) → auto-generated id = 42
   d. jwtUtil.generateAccessToken(42, email) → AT signed with HS256 key
   e. jwtUtil.generateRefreshToken(42, email) → RT signed with HS256 key
   f. hashToken(RT) → SHA-256 hex
   g. refreshTokenRepository.save({ userId:42, tokenHash:hex, expiresAt:now+7d })

5. Returns AuthResponse { accessToken, refreshToken, type:"Bearer", expiresIn:900, user:{...} }

6. Browser stores tokens in tokenStore.js (in-memory + localStorage)
   Redux state is also updated by authSlice.applyAuth()
```

### 12.2 Full Refresh Flow

```
1. Access token expires (or 401/403 received)

2. Frontend's requestWithRefresh.js calls POST /api/auth/refresh
   Body: { refreshToken: RT }

3. JwtAuthFilter → public path → skip

4. AuthController.refresh() → authService.refresh(RT)

5. AuthService.refresh():
   a. jwtUtil.validateToken(RT) → HS256 signature OK, not expired → true
   b. jwtUtil.getUserIdFromToken(RT) → userId = 42
   c. SHA-256(RT) → hash
   d. refreshTokenRepository.findByTokenHash(hash) → found, expiresAt > now ✓
   e. refreshTokenRepository.delete(stored)  ← ROTATION: consume old RT
   f. Generate new AT_2 + RT_2
   g. save SHA-256(RT_2) to DB
   h. Return new AuthResponse

6. Frontend requestWithRefresh:
   a. refresh.fulfilled fires → authSlice.applyAuth() → tokenStore.setTokens(AT_2, RT_2)
   b. Retry original request with AT_2 (read synchronously from tokenStore)
```

### 12.3 Task Service Token Validation (No HTTP Call)

```
Task Service receives: GET /api/tasks  Authorization: Bearer AT

task-service JwtAuthFilter:
└── jwtUtil.validateToken(AT)
    └── Jwts.parser()
          .verifyWith(key)  ← SAME SECRET as auth-service
          .build()
          .parseSignedClaims(AT)  ← validates signature locally
    → userId extracted from sub claim
    → SecurityContext populated
```

The task-service **does not call auth-service** to validate tokens. It re-derives the signature using the shared secret and trusts the result. This avoids inter-service HTTP latency on every API call.

---

*End of Auth Service Technical Document*
