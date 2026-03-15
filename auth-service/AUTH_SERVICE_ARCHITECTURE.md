# Auth Service — Complete Architecture Document

> Stack: Spring Boot 3 · Spring Security 6 · JJWT · BCrypt · PostgreSQL · Hibernate/JPA · Gradle

---

## Table of Contents

1. [High-Level Design (HLD)](#1-high-level-design-hld)
2. [Package Structure](#2-package-structure)
3. [Database Design](#3-database-design)
4. [Entity Layer](#4-entity-layer)
5. [Repository Layer](#5-repository-layer)
6. [Security Layer — Spring Security + JWT](#6-security-layer--spring-security--jwt)
7. [Service Layer — Business Logic](#7-service-layer--business-logic)
8. [Controller Layer — REST API](#8-controller-layer--rest-api)
9. [DTO Layer — Data Transfer Objects](#9-dto-layer--data-transfer-objects)
10. [Exception Handling](#10-exception-handling)
11. [Complete Flow Diagrams](#11-complete-flow-diagrams)
12. [JWT Deep Dive — Access + Refresh Tokens](#12-jwt-deep-dive--access--refresh-tokens)
13. [Refresh Token Rotation + Reuse Detection](#13-refresh-token-rotation--reuse-detection)
14. [Spring Security Filter Chain](#14-spring-security-filter-chain)
15. [Configuration Deep Dive](#15-configuration-deep-dive)

---

## 1. High-Level Design (HLD)

### System Context

```
┌────────────────────────────────────────────────────────────────────┐
│                        React Frontend                              │
│            (Axios with request/response interceptors)              │
└──────────────────────────────┬─────────────────────────────────────┘
                               │ HTTP/JSON  (port 3000 → proxy → 8081)
                               ▼
┌────────────────────────────────────────────────────────────────────┐
│                    AUTH SERVICE  :8081                             │
│                                                                    │
│  ┌─────────────┐   ┌─────────────┐   ┌────────────────────────┐  │
│  │  Controllers│ → │  Services   │ → │ Repositories (Spring   │  │
│  │  (REST API) │   │  (Business) │   │  Data JPA)             │  │
│  └─────────────┘   └─────────────┘   └────────────┬───────────┘  │
│                                                    │              │
│  ┌──────────────────────────────────────────────┐  │              │
│  │   Spring Security Filter Chain               │  │              │
│  │   JwtAuthFilter → Authentication             │  │              │
│  └──────────────────────────────────────────────┘  │              │
└────────────────────────────────────────────────────┼──────────────┘
                                                     │ JDBC
                                                     ▼
                                         ┌───────────────────────┐
                                         │ PostgreSQL  :5432      │
                                         │  DB: auth_db           │
                                         │  users table           │
                                         │  refresh_tokens table  │
                                         └───────────────────────┘
```

### Responsibilities

| Responsibility | Detail |
|---|---|
| **User Registration** | Validate input, hash password with BCrypt, persist user, issue JWT pair |
| **User Login** | Verify credentials, invalidate old tokens, issue new JWT pair |
| **Token Refresh** | Validate refresh token, detect reuse/replay attacks, conditionally rotate, issue new access token |
| **User Profile** | Return current user's profile (`GET /api/users/me`) |
| **User Directory** | Return all registered users (for task assignee dropdowns in task-service) |
| **Stateless Security** | Validate JWT on every protected request; no sessions |

### Design Principles Applied

- **SRP (Single Responsibility)**: Each class does one thing — `JwtUtil` signs/validates tokens, `AuthService` handles business logic, controllers only do HTTP plumbing.
- **Constructor Injection**: All dependencies injected via constructor (no field injection) — easier to test, explicit dependencies.
- **DTO pattern**: Entities never leave the service layer — only DTOs cross the boundary. Prevents accidental leaking of `passwordHash`.
- **Stateless**: `SessionCreationPolicy.STATELESS` — no `HttpSession` created. Every request proves its identity via JWT.

---

## 2. Package Structure

```
com.taskmgmt.auth/
│
├── AuthServiceApplication.java     ← @SpringBootApplication bootstrap
│
├── config/
│   └── WebLoggingConfig.java       ← CommonsRequestLoggingFilter bean
│
├── controller/
│   ├── AuthController.java         ← /api/auth/register, /login, /refresh
│   ├── UserController.java         ← /api/users/me, /api/users, /api/users/{id}
│   └── HealthController.java       ← /actuator/health
│
├── dto/                            ← Request/Response shapes (Java Records)
│   ├── RegisterRequest.java
│   ├── LoginRequest.java
│   ├── RefreshRequest.java
│   ├── AuthResponse.java
│   └── UserDto.java
│
├── entity/                         ← JPA entities (DB tables)
│   ├── User.java
│   └── RefreshToken.java
│
├── exception/
│   ├── TokenExpiredException.java  ← Custom exception for expired/invalid tokens
│   └── GlobalExceptionHandler.java ← @RestControllerAdvice → uniform JSON errors
│
├── repository/                     ← Spring Data JPA interfaces
│   ├── UserRepository.java
│   └── RefreshTokenRepository.java
│
├── security/
│   ├── SecurityConfig.java         ← Filter chain, CORS, permitAll rules
│   ├── JwtUtil.java                ← Sign, validate, rotate JWTs
│   └── JwtAuthFilter.java          ← OncePerRequestFilter — reads JWT from header
│
└── service/
    └── AuthService.java            ← All business logic: register/login/refresh/users
```

---

## 3. Database Design

### Schema (auto-managed by Hibernate `ddl-auto: update`)

```sql
-- Users: one row per registered person
CREATE TABLE users (
    id           BIGSERIAL PRIMARY KEY,
    name         VARCHAR(100)  NOT NULL,
    email        VARCHAR(255)  NOT NULL UNIQUE,   -- index: uk_email
    password_hash VARCHAR(255) NOT NULL,           -- BCrypt hash, NEVER the raw password
    created_at   TIMESTAMP     NOT NULL DEFAULT now()
);

-- Refresh tokens: one active row per user session
-- token_hash stores SHA-256(rawToken), never the token itself
CREATE TABLE refresh_tokens (
    id          BIGSERIAL PRIMARY KEY,
    user_id     BIGINT        NOT NULL,            -- index: idx_user_id
    token_hash  VARCHAR(512)  NOT NULL UNIQUE,     -- uk_token_hash (prevents duplicates)
    expires_at  TIMESTAMP     NOT NULL,
    created_at  TIMESTAMP     NOT NULL DEFAULT now()
);
```

### Why store a hash of the refresh token?

If the `refresh_tokens` table is ever leaked (SQL injection, backup theft), the attacker only gets SHA-256 hashes. SHA-256 is a one-way function — they cannot reverse it back to the original token strings. The raw token string is only ever sent over HTTPS, never persisted.

### Entity-Relationship

```
users (1) ──────────────────── (N) refresh_tokens
  id  ←─── user_id (FK concept, no FK constraint for simplicity)
```

No foreign key constraint on `user_id` by design — simplifies `deleteByUserId` without needing cascade rules at the DB level.

---

## 4. Entity Layer

### `User.java`

```java
@Entity
@Table(name = "users", indexes = @Index(unique = true, columnList = "email"))
public class User {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;                   // auto-increment PK

    @Column(nullable = false, length = 100)
    private String name;

    @Column(nullable = false, unique = true, length = 255)
    private String email;              // used as the login identifier

    @Column(nullable = false, length = 255)
    private String passwordHash;       // BCrypt result — NEVER the raw password

    @Column(nullable = false, updatable = false)
    private Instant createdAt = Instant.now();  // set once at object creation
}
```

**Key design choices:**
- `updatable = false` on `createdAt` — Hibernate ignores it in UPDATE statements
- No `@NotNull` JPA constraints on `passwordHash` at DB level to avoid bootstrap issues, but service validates before save
- `email` has `unique = true` which creates a DB-level unique index

### `RefreshToken.java`

```java
@Entity
@Table(name = "refresh_tokens", indexes = @Index(columnList = "user_id"))
public class RefreshToken {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "user_id", nullable = false)
    private Long userId;               // no @ManyToOne — avoids loading User on every token lookup

    @Column(nullable = false, unique = true, length = 512)
    private String tokenHash;          // SHA-256 hex digest of the raw JWT

    @Column(nullable = false)
    private Instant expiresAt;

    private Instant createdAt = Instant.now();
}
```

**Why `userId` as a plain `Long` instead of `@ManyToOne User`?**
If we used `@ManyToOne`, every `findByTokenHash` query would JOIN the `users` table, loading the password hash and all user fields for no reason. The plain `Long` keeps token lookups to a single indexed query on `refresh_tokens` only.

---

## 5. Repository Layer

### `UserRepository`

```java
public interface UserRepository extends JpaRepository<User, Long> {
    Optional<User> findByEmail(String email);       // login lookup
    boolean existsByEmail(String email);             // duplicate check on register
    List<User> findAllByOrderByNameAsc();            // user directory
}
```

Spring Data JPA generates the SQL from the method name:
- `findByEmail` → `SELECT * FROM users WHERE email = ?`
- `existsByEmail` → `SELECT COUNT(*) > 0 FROM users WHERE email = ?`
- `findAllByOrderByNameAsc` → `SELECT * FROM users ORDER BY name ASC`

### `RefreshTokenRepository`

```java
public interface RefreshTokenRepository extends JpaRepository<RefreshToken, Long> {
    Optional<RefreshToken> findByTokenHash(String tokenHash);  // token lookup on refresh
    void deleteByUserId(Long userId);                          // logout / reuse detection
}
```

`deleteByUserId` is used in two security-critical places:
1. **Login** — wipes any old session before issuing a new token
2. **Reuse detection** — wipes ALL sessions when a replay attack is detected

---

## 6. Security Layer — Spring Security + JWT

### SecurityConfig

```java
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public SecurityFilterChain filterChain(HttpSecurity http) throws Exception {
        http
            .cors(cors -> cors.configurationSource(corsConfigurationSource()))
            .csrf(csrf -> csrf.disable())          // REST APIs use JWT, not cookies → no CSRF needed
            .sessionManagement(session ->
                session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))  // no HttpSession
            .authorizeHttpRequests(auth -> auth
                .requestMatchers(
                    "/api/auth/register",
                    "/api/auth/login",
                    "/api/auth/refresh",
                    "/actuator/health"
                ).permitAll()                      // public endpoints, no token required
                .anyRequest().authenticated())     // everything else needs a valid JWT
            .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);
        return http.build();
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();        // strength 10 by default (~100ms per hash)
    }
}
```

**Why is CSRF disabled?**
CSRF attacks exploit cookie-based session authentication. Since this service is stateless (JWT in Authorization header, not a cookie), there is no session cookie for an attacker to hijack. CSRF protection would add complexity for zero benefit.

### `JwtAuthFilter` — The Token Gatekeeper

Extends `OncePerRequestFilter` — Spring guarantees it runs exactly once per HTTP request (not once per servlet forward/include).

```java
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(request, response, filterChain) {

        // 1. Skip public paths — prevents a valid-but-expired ACCESS token from
        //    causing a 403 on the /refresh endpoint itself.
        if (isPublicAuthPath(request.getRequestURI())) {
            filterChain.doFilter(request, response);
            return;
        }

        // 2. Extract "Bearer <token>" from Authorization header
        String token = extractToken(request);

        // 3. Validate the JWT signature and expiry
        if (StringUtils.hasText(token) && jwtUtil.validateToken(token)) {

            // 4. Extract userId from the JWT subject claim
            Long userId = jwtUtil.getUserIdFromToken(token);

            // 5. Build a Spring Security Authentication object with userId as principal
            UsernamePasswordAuthenticationToken auth =
                new UsernamePasswordAuthenticationToken(userId, null, Collections.emptyList());

            // 6. Store in SecurityContext — controllers read it via Authentication parameter
            SecurityContextHolder.getContext().setAuthentication(auth);
        }

        // 7. Continue the filter chain (request proceeds to controller)
        filterChain.doFilter(request, response);
    }
}
```

**Why use `Long userId` as the principal?**
The principal is whatever you want downstream code to use to identify the caller. Using `Long userId` (from the JWT `sub` claim) is simple, fast (no DB lookup), and type-safe. Controllers read it as:
```java
Long userId = (Long) authentication.getPrincipal();
```

### `JwtUtil` — Token Factory

```java
@Component
public class JwtUtil {
    private final SecretKey key;           // HMAC-SHA256 key derived from jwt.secret config
    private final long accessExpirationMs; // 900,000ms = 15 minutes
    private final long refreshExpirationMs;// 604,800,000ms = 7 days

    // Access token: short-lived, stateless validation (no DB lookup)
    public String generateAccessToken(Long userId, String email) {
        return Jwts.builder()
            .subject(String.valueOf(userId))  // "sub" claim = userId
            .claim("email", email)            // custom claim
            .issuedAt(new Date())
            .expiration(new Date(now + accessExpirationMs))
            .signWith(key)
            .compact();
    }

    // Refresh token: same structure, much longer expiry
    public String generateRefreshToken(Long userId, String email) { ... }

    // Validate signature + expiry; returns false instead of throwing
    public boolean validateToken(String token) {
        try { parseClaims(token); return true; }
        catch (JwtException | IllegalArgumentException e) { return false; }
    }

    // Used by controllers to identify the caller
    public Long getUserIdFromToken(String token) {
        return Long.parseLong(parseClaims(token).getSubject());
    }
}
```

**JWT Structure (decoded):**
```json
Header:  { "alg": "HS256" }
Payload: { "sub": "42",
           "email": "alice@example.com",
           "iat": 1700000000,
           "exp": 1700000900 }
Signature: HMAC-SHA256(base64(header) + "." + base64(payload), secret)
```

The signature binds the payload to the secret. Any tampering of claims (e.g. changing `sub` to a different userId) invalidates the signature → `validateToken()` returns false.

---

## 7. Service Layer — Business Logic

### `AuthService` — all operations

#### Register

```java
@Transactional
public AuthResponse register(RegisterRequest request) {
    // 1. Check duplicate email (service-level guard on top of DB unique constraint)
    if (userRepository.existsByEmail(request.email())) {
        throw new IllegalArgumentException("Email already registered");
    }

    // 2. Create user — NEVER store raw password
    User user = new User();
    user.setPasswordHash(passwordEncoder.encode(request.password()));  // BCrypt hash
    user = userRepository.save(user);

    // 3. Issue JWT pair
    String accessToken  = jwtUtil.generateAccessToken(user.getId(), user.getEmail());
    String refreshToken = jwtUtil.generateRefreshToken(user.getId(), user.getEmail());
    saveRefreshToken(user.getId(), refreshToken);  // stores SHA-256(refreshToken)

    return AuthResponse.of(accessToken, refreshToken, ...);
}
```

#### Login

```java
@Transactional
public AuthResponse login(LoginRequest request) {
    // 1. Find user by email (constant-time lookup via indexed column)
    User user = userRepository.findByEmail(request.email())
        .orElseThrow(() -> new IllegalArgumentException("Invalid email or password"));
    // Note: "Invalid email or password" — never reveal which is wrong (timing attack defense)

    // 2. BCrypt comparison (handles the salt internally)
    if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
        throw new IllegalArgumentException("Invalid email or password");
    }

    // 3. Invalidate ALL previous sessions for this user
    //    Prevents multiple active refresh tokens from accumulating
    refreshTokenRepository.deleteByUserId(user.getId());

    // 4. Issue fresh JWT pair
    String accessToken  = jwtUtil.generateAccessToken(user.getId(), user.getEmail());
    String refreshToken = jwtUtil.generateRefreshToken(user.getId(), user.getEmail());
    saveRefreshToken(user.getId(), refreshToken);

    return AuthResponse.of(accessToken, refreshToken, ...);
}
```

#### Refresh (with rotation + reuse detection)

```java
@Transactional
public AuthResponse refresh(String refreshTokenRaw) {
    // 1. Validate JWT signature and expiry
    if (!jwtUtil.validateToken(refreshTokenRaw)) {
        throw new TokenExpiredException("Refresh token is invalid or has expired.");
    }

    Long userId = jwtUtil.getUserIdFromToken(refreshTokenRaw);
    String hash = hashToken(refreshTokenRaw);  // SHA-256 hex

    // 2. Reuse Detection — look for this hash in the DB
    Optional<RefreshToken> storedOpt = refreshTokenRepository.findByTokenHash(hash);
    if (storedOpt.isEmpty()) {
        // Hash not found = token was already rotated (consumed) or is a replay.
        // We don't know if attacker or legitimate user is calling — invalidate ALL sessions.
        refreshTokenRepository.deleteByUserId(userId);
        throw new TokenExpiredException("Suspicious activity. All sessions invalidated.");
    }

    // 3. Check DB-level expiry (belt-and-suspenders with JWT expiry)
    RefreshToken stored = storedOpt.get();
    if (stored.getExpiresAt().isBefore(Instant.now())) {
        refreshTokenRepository.delete(stored);
        throw new TokenExpiredException("Refresh token has expired.");
    }

    // 4. Issue new access token
    String newAccess = jwtUtil.generateAccessToken(userId, user.getEmail());

    // 5. Conditional rotation (see Section 13 for full explanation)
    String newRefresh = jwtUtil.rotateRefreshToken(refreshTokenRaw, userId, user.getEmail());
    if (newRefresh.equals(refreshTokenRaw)) {
        // Same token — DB record stays as-is (no delete+insert)
        log.debug("Refresh token reused (midpoint not reached) for userId={}", userId);
    } else {
        // New token — swap the DB record
        refreshTokenRepository.delete(stored);
        refreshTokenRepository.flush();    // flush DELETE before INSERT (same Hibernate session)
        saveRefreshToken(userId, newRefresh);
        log.debug("Refresh token rotated for userId={}", userId);
    }

    return AuthResponse.of(newAccess, newRefresh, ...);
}
```

#### Token Storage Helper

```java
private void saveRefreshToken(Long userId, String refreshTokenRaw) {
    RefreshToken rt = new RefreshToken();
    rt.setUserId(userId);
    rt.setTokenHash(hashToken(refreshTokenRaw));  // NEVER store raw token
    rt.setExpiresAt(Instant.now().plusSeconds(jwtUtil.getRefreshExpirationSeconds()));
    refreshTokenRepository.save(rt);
}

private static String hashToken(String token) {
    MessageDigest md = MessageDigest.getInstance("SHA-256");
    byte[] digest = md.digest(token.getBytes(StandardCharsets.UTF_8));
    StringBuilder sb = new StringBuilder();
    for (byte b : digest) sb.append(String.format("%02x", b));
    return sb.toString();
}
```

---

## 8. Controller Layer — REST API

### `AuthController` — Public Endpoints

| Method | Path | Request Body | Response | Auth |
|---|---|---|---|---|
| `POST` | `/api/auth/register` | `RegisterRequest` | `AuthResponse` | None |
| `POST` | `/api/auth/login` | `LoginRequest` | `AuthResponse` | None |
| `POST` | `/api/auth/refresh` | `RefreshRequest` | `AuthResponse` | None |

```java
@PostMapping("/register")
public ResponseEntity<AuthResponse> register(@Valid @RequestBody RegisterRequest request) {
    return ResponseEntity.ok(authService.register(request));
}
// @Valid triggers Bean Validation on the request DTO fields before the method runs.
// If validation fails, MethodArgumentNotValidException is thrown → GlobalExceptionHandler → 400
```

### `UserController` — Protected Endpoints

| Method | Path | Response | Auth |
|---|---|---|---|
| `GET` | `/api/users/me` | `UserDto` | JWT Required |
| `GET` | `/api/users` | `List<UserDto>` | JWT Required |
| `GET` | `/api/users/{id}` | `UserDto` | JWT Required |

```java
@GetMapping("/me")
public ResponseEntity<UserDto> me(Authentication authentication) {
    Long userId = (Long) authentication.getPrincipal();  // set by JwtAuthFilter
    return authService.getCurrentUser(userId)
        .map(ResponseEntity::ok)
        .orElse(ResponseEntity.notFound().build());
}
```

Spring automatically injects the `Authentication` object because `JwtAuthFilter` set it in `SecurityContextHolder`.

---

## 9. DTO Layer — Data Transfer Objects

All DTOs are **Java Records** — immutable, auto-generate equals/hashCode/toString, no boilerplate.

```java
// Input validation on request DTOs
public record RegisterRequest(
    @NotBlank @Size(min = 2, max = 100) String name,
    @NotBlank @Email String email,
    @NotBlank @Size(min = 6, max = 100) String password
) {}

// Response DTO — never includes passwordHash
public record UserDto(Long id, String name, String email, Instant createdAt) {}

// The full auth response returned on login/register/refresh
public record AuthResponse(
    String accessToken,
    String refreshToken,
    String type,       // always "Bearer"
    long expiresIn,    // seconds until access token expires (for frontend timer)
    UserDto user
) {
    public static AuthResponse of(String access, String refresh, long expiresIn, UserDto user) {
        return new AuthResponse(access, refresh, "Bearer", expiresIn, user);
    }
}
```

**Why Records?** A record with `N` fields generates all of: constructor, getters, `equals()`, `hashCode()`, `toString()` automatically. Compared to a class with Lombok `@Data`, records are a JDK standard (no annotation processor needed).

---

## 10. Exception Handling

`@RestControllerAdvice` + `@ExceptionHandler` — a cross-cutting concern that intercepts exceptions thrown from any controller and converts them into uniform JSON responses.

```java
@RestControllerAdvice
public class GlobalExceptionHandler {

    // IllegalArgumentException → 400 Bad Request
    // Used for: "Email already registered", "Invalid email or password"
    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Map<String, String>> handleBadRequest(IllegalArgumentException ex) {
        return ResponseEntity.status(400)
            .body(Map.of("error", msg, "message", msg));
    }

    // TokenExpiredException → 401 Unauthorized
    // Used for: expired/invalid/replayed tokens
    @ExceptionHandler(TokenExpiredException.class)
    public ResponseEntity<Map<String, String>> handleTokenExpired(...) {
        return ResponseEntity.status(401).body(...);
    }

    // @Valid failures → 400 with field-level messages
    // e.g. "email: must be a well-formed email address, password: size must be between 6 and 100"
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<Map<String, String>> handleValidation(...) { ... }

    // DataAccessException → 500 with a user-friendly message
    // Catches Hibernate/PostgreSQL errors (duplicate key, connection refused, etc.)
    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Map<String, String>> handleDataAccess(...) {
        return ResponseEntity.status(500).body(Map.of("error",
            "Database error. Ensure PostgreSQL is running (docker compose up -d)."));
    }
}
```

**Response shape (consistent across all errors):**
```json
{ "error": "Email already registered", "message": "Email already registered" }
```

The Axios interceptor in the frontend reads `error.response.data.message` to display the error to the user.

---

## 11. Complete Flow Diagrams

### Registration Flow

```
POST /api/auth/register
Body: { name, email, password }
          │
          ▼
[Spring Security] – isPublicPath("/api/auth/register") → bypass filter
          │
          ▼
[AuthController.register()] – @Valid validates DTO fields
          │ IllegalArgumentException if validation fails → 400
          ▼
[AuthService.register()]
  │  existsByEmail(email)?
  │    YES → throw IllegalArgumentException("Email already registered") → 400
  │    NO  → continue
  │
  │  BCryptPasswordEncoder.encode(password)
  │    → "$2a$10$..." (60-char hash, includes salt + cost factor)
  │
  │  userRepository.save(user)
  │    → INSERT INTO users (name, email, password_hash, created_at) VALUES (...)
  │
  │  jwtUtil.generateAccessToken(userId, email)
  │    → Signs JWT: sub=userId, email=email, exp=now+15min
  │
  │  jwtUtil.generateRefreshToken(userId, email)
  │    → Signs JWT: sub=userId, email=email, exp=now+7days
  │
  │  saveRefreshToken(userId, refreshToken)
  │    → SHA-256(refreshToken) → INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
  │
  └─ return AuthResponse { accessToken, refreshToken, type="Bearer", expiresIn=900, user }
          │
          ▼
Response 200 OK
```

### Login Flow

```
POST /api/auth/login
Body: { email, password }
          │
          ▼
[AuthService.login()]
  │  findByEmail(email)
  │    NOT FOUND → throw "Invalid email or password" → 400
  │                (same message for wrong email and wrong password — prevents enumeration)
  │
  │  passwordEncoder.matches(rawPassword, storedHash)
  │    → BCrypt.verify — re-hashes with the embedded salt and compares
  │    MISMATCH → throw "Invalid email or password" → 400
  │
  │  deleteByUserId(userId)
  │    → DELETE FROM refresh_tokens WHERE user_id = ? (wipes all existing sessions)
  │
  │  generateAccessToken + generateRefreshToken
  │  saveRefreshToken (SHA-256 hash stored)
  │
  └─ return AuthResponse
```

### Token Refresh Flow

```
POST /api/auth/refresh
Body: { refreshToken: "eyJ..." }
          │
          ▼
[JwtAuthFilter]
  isPublicPath("/api/auth/refresh") → bypass (no Authorization header processing)
          │
          ▼
[AuthService.refresh()]
  │
  ├─ jwtUtil.validateToken(refreshToken)
  │    INVALID/EXPIRED → throw TokenExpiredException → 401
  │
  ├─ getUserIdFromToken(refreshToken) → userId
  │
  ├─ hashToken(refreshToken) → SHA-256 hex
  │
  ├─ refreshTokenRepository.findByTokenHash(hash)
  │    EMPTY (not in DB) →
  │      deleteByUserId(userId)  ← wipe all sessions (reuse/replay detected)
  │      throw TokenExpiredException("Suspicious activity") → 401
  │
  ├─ stored.getExpiresAt().isBefore(now) → expired
  │      delete(stored)
  │      throw TokenExpiredException("Refresh token has expired") → 401
  │
  ├─ generateAccessToken(userId, email) → newAccess
  │
  ├─ rotateRefreshToken(refreshToken, userId, email)
  │    remaining > half-lifetime? → return SAME token (no DB change)
  │    remaining ≤ half-lifetime? → generate NEW token
  │         delete(stored) + flush() + saveRefreshToken(userId, newToken)
  │
  └─ return AuthResponse { newAccess, newRefresh, expiresIn, user }
```

---

## 12. JWT Deep Dive — Access + Refresh Tokens

### Token Structure

Every JWT has three Base64URL-encoded parts separated by dots:

```
eyJhbGciOiJIUzI1NiJ9   ← Header (algorithm)
.
eyJzdWIiOiI0MiIsImVtYWlsIjoiYWxpY2VAZXhhbXBsZS5jb20iLCJpYXQiOjE3MDAwMDAwMDAsImV4cCI6MTcwMDAwMDkwMH0
                        ← Payload (claims)
.
SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c
                        ← Signature (HMAC-SHA256)
```

**Decoded Payload:**
```json
{
  "sub": "42",
  "email": "alice@example.com",
  "iat": 1700000000,
  "exp": 1700000900
}
```

### Access Token vs Refresh Token

| Property | Access Token | Refresh Token |
|---|---|---|
| **Lifetime** | 15 minutes | 7 days |
| **Stored in DB** | No | Yes (as SHA-256 hash) |
| **Used for** | API authorization on every request | Getting a new access token |
| **Sent with** | `Authorization: Bearer <token>` header | POST body to `/api/auth/refresh` |
| **Stateless validation** | Yes (JWT signature check only) | No (DB lookup required) |
| **Rotation** | Fresh on every refresh call | Conditional (midpoint-based) |

### Why two tokens?

- **Short access token** = small blast radius if stolen. Attacker can only use it for 15 minutes max.
- **Long refresh token** = good UX. User doesn't re-login every 15 minutes.
- **DB-backed refresh token** = can be revoked. Pure access tokens cannot be revoked (stateless). Logout invalidates the refresh token, so no new access tokens can be issued.

### Token Generation in Code

```java
private String buildToken(Long userId, String email, long expirationMs) {
    Date now    = new Date();
    Date expiry = new Date(now.getTime() + expirationMs);
    return Jwts.builder()
            .subject(String.valueOf(userId))  // "sub" claim — who this token is for
            .claim("email", email)            // custom claim — carried as extra data
            .issuedAt(now)                    // "iat" claim
            .expiration(expiry)              // "exp" claim — library enforces this on parse
            .signWith(key)                   // HMAC-SHA256 signature
            .compact();                      // base64url(header).base64url(payload).signature
}
```

### Token Validation

```java
public boolean validateToken(String token) {
    try {
        Jwts.parser()
            .verifyWith(key)          // re-compute HMAC and compare to signature
            .build()
            .parseSignedClaims(token) // also checks "exp" claim → throws ExpiredJwtException
            .getPayload();
        return true;
    } catch (JwtException | IllegalArgumentException e) {
        return false;  // expired, tampered, or malformed — all treated the same
    }
}
```

---

## 13. Refresh Token Rotation + Reuse Detection

### Why Rotate Refresh Tokens?

If a refresh token is stolen (e.g. XSS, MITM, device theft), an attacker can call `/refresh` indefinitely and always get a new access token — the user never gets logged out.

**Rotation** means: every time you call `/refresh`, the old token is **invalidated** and replaced with a new one. Now if an attacker and the legitimate user both have the same token, whoever calls `/refresh` first gets a new token. The other gets a "token not found" error.

### Midpoint-Based Rotation

Rotating on EVERY refresh call is aggressive — it means if a user has two browser tabs open, the second tab's refresh invalidates the first tab's token.

**Midpoint rotation** is a trade-off:
```java
public String rotateRefreshToken(String oldToken, Long userId, String email) {
    Date expiry = parseClaims(oldToken).getExpiration();
    long remainingMs = expiry.getTime() - System.currentTimeMillis();

    if (remainingMs > refreshExpirationMs / 2) {
        // More than 3.5 days remaining → return the SAME token (no rotation)
        // Window of exposure is bounded: at most half the lifetime (3.5 days)
        return oldToken;
    }
    // Less than 3.5 days remaining → issue a new token
    return generateRefreshToken(userId, email);
}
```

**Timeline visualization:**
```
Day 0                    Day 3.5                  Day 7
  │──────────────────────────│────────────────────────│
  │  SAME TOKEN RETURNED     │  NEW TOKEN ON REFRESH  │
  │  (no DB record change)   │  (old deleted, new ins)│
  ├── issued ───────────────►│                        │
                             └── midpoint ────────────►expiry
```

### Reuse Detection (Refresh Token Family)

```java
Optional<RefreshToken> storedOpt = refreshTokenRepository.findByTokenHash(hash);
if (storedOpt.isEmpty()) {
    // The hash is valid JWT signature, but NOT in the DB.
    // Two possible scenarios:
    //   1. User rotated from RT1 → RT2. Attacker replays RT1 (stolen earlier).
    //   2. Attacker got RT2, used it. Now user tries to use their RT2 — but it's gone.
    // We cannot tell who is legitimate → NUKE ALL sessions.
    refreshTokenRepository.deleteByUserId(userId);
    throw new TokenExpiredException("Suspicious activity. All sessions invalidated.");
}
```

This implements the **"Refresh Token Family"** strategy from OAuth 2.0 Security Best Practices (RFC 9700). Both the attacker and the victim are forced to log in again.

### The Duplicate Key Bug and Fix

When `rotateRefreshToken()` returns the SAME token:
- Old code: `delete(stored)` → then `save(new record with same hash)` — both in one Hibernate session
- Hibernate batches writes → DELETE and INSERT for the same hash both queued together
- PostgreSQL processes the INSERT before it sees the DELETE → **duplicate key violation → 500**

**Fix:** Don't touch the DB at all when the token doesn't change:
```java
if (newRefresh.equals(refreshTokenRaw)) {
    // Existing DB record is still valid — don't touch it
} else {
    refreshTokenRepository.delete(stored);
    refreshTokenRepository.flush();   // ← force DELETE to DB BEFORE INSERT
    saveRefreshToken(userId, newRefresh);
}
```

The `flush()` call forces Hibernate to send the pending DELETE to PostgreSQL before the subsequent `save()` (INSERT) is queued. Without it, Hibernate might reorder operations within the same session.

---

## 14. Spring Security Filter Chain

Every HTTP request passes through this chain in order:

```
Request
  │
  ├─ DisableEncodeUrlFilter
  ├─ WebAsyncManagerIntegrationFilter
  ├─ SecurityContextHolderFilter      ← sets up the SecurityContext thread-local
  ├─ HeaderWriterFilter               ← adds security headers (X-Frame-Options, etc.)
  ├─ CorsFilter                       ← handles CORS preflight and adds headers
  ├─ LogoutFilter
  ├─ [JwtAuthFilter] ◄────────────── ← OUR CUSTOM FILTER (runs before UsernamePassword)
  │    reads JWT → validates → sets Authentication in SecurityContextHolder
  ├─ UsernamePasswordAuthenticationFilter (Spring default, not configured → skipped)
  ├─ RequestCacheAwareFilter
  ├─ SecurityContextHolderAwareRequestFilter
  ├─ AnonymousAuthenticationFilter    ← sets anonymous auth if no JWT found
  ├─ SessionManagementFilter          ← checks session policy (STATELESS → no-op)
  ├─ ExceptionTranslationFilter       ← converts AccessDeniedException → 401/403
  └─ AuthorizationFilter              ← checks .anyRequest().authenticated()
          │
          ▼
     [Controller Method]
```

After `JwtAuthFilter` sets the `Authentication`, `AuthorizationFilter` sees a non-null, non-anonymous authentication object → request is allowed to proceed.

---

## 15. Configuration Deep Dive

### `application.yml`

```yaml
spring:
  datasource:
    url: jdbc:postgresql://${POSTGRES_HOST:localhost}:${POSTGRES_PORT:5432}/auth_db
    # ${VAR:default} syntax: reads env var, falls back to default
    # → run locally: localhost:5432
    # → run in Docker: set POSTGRES_HOST=postgres-auth container name

  jpa:
    hibernate:
      ddl-auto: update
      # 'update': creates tables if missing, adds columns if entity adds new fields.
      # Does NOT drop columns (safe for dev, but use migrations in production).

jwt:
  secret: ${JWT_SECRET:task-management-jwt-secret-key-min-256-bits-for-hs256-algorithm}
  access-expiration-ms:  900000    # 15 minutes
  refresh-expiration-ms: 604800000 # 7 days
  # MUST be identical in task-service so it can validate tokens issued here.

server:
  port: 8081
  # Runs on 8081 to avoid conflict with task-service (8082).
```

### HikariCP Connection Pool

```yaml
hikari:
  maximum-pool-size: 10
  # HikariCP maintains a pool of 10 persistent DB connections.
  # When a request needs a DB connection, it borrows one from the pool
  # and returns it when done — no connection setup overhead per request.
  # Under heavy load, the 11th concurrent request waits for a free connection.
```

### CORS Configuration

```java
CorsConfiguration config = new CorsConfiguration();
config.setAllowedOrigins(List.of("http://localhost:3000"));  // React dev server
config.setAllowedMethods(List.of("GET", "POST", "PUT", "DELETE", "OPTIONS"));
config.setAllowedHeaders(List.of("*"));   // allows Authorization, Content-Type, etc.
config.setAllowCredentials(true);         // needed if cookies are used (not in our case, but safe)
```

CORS preflight: browsers send an `OPTIONS` request first. Spring's `CorsFilter` handles it and returns the allowed-methods headers. The actual request follows.
