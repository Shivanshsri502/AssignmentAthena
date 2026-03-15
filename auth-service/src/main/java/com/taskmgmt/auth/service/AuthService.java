package com.taskmgmt.auth.service;

import com.taskmgmt.auth.dto.*;
import com.taskmgmt.auth.entity.RefreshToken;
import com.taskmgmt.auth.entity.User;
import com.taskmgmt.auth.exception.TokenExpiredException;
import com.taskmgmt.auth.repository.RefreshTokenRepository;
import com.taskmgmt.auth.repository.UserRepository;
import com.taskmgmt.auth.security.JwtUtil;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

@Service
public class AuthService {

    private static final Logger log = LoggerFactory.getLogger(AuthService.class);

    private final UserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;

    public AuthService(UserRepository userRepository, RefreshTokenRepository refreshTokenRepository,
                       PasswordEncoder passwordEncoder, JwtUtil jwtUtil) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.passwordEncoder = passwordEncoder;
        this.jwtUtil = jwtUtil;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        if (userRepository.existsByEmail(request.email())) {
            throw new IllegalArgumentException("Email already registered");
        }
        User user = new User();
        user.setName(request.name());
        user.setEmail(request.email());
        user.setPasswordHash(passwordEncoder.encode(request.password()));
        user = userRepository.save(user);

        String accessToken = jwtUtil.generateAccessToken(user.getId(), user.getEmail());
        String refreshToken = jwtUtil.generateRefreshToken(user.getId(), user.getEmail());
        saveRefreshToken(user.getId(), refreshToken);

        return AuthResponse.of(accessToken, refreshToken, jwtUtil.getAccessExpirationSeconds(), toUserDto(user));
    }

    @Transactional
    public AuthResponse login(LoginRequest request) {
        User user = userRepository.findByEmail(request.email())
                .orElseThrow(() -> new IllegalArgumentException("Invalid email or password"));
        if (!passwordEncoder.matches(request.password(), user.getPasswordHash())) {
            throw new IllegalArgumentException("Invalid email or password");
        }

        refreshTokenRepository.deleteByUserId(user.getId());
        String accessToken = jwtUtil.generateAccessToken(user.getId(), user.getEmail());
        String refreshToken = jwtUtil.generateRefreshToken(user.getId(), user.getEmail());
        saveRefreshToken(user.getId(), refreshToken);

        return AuthResponse.of(accessToken, refreshToken, jwtUtil.getAccessExpirationSeconds(), toUserDto(user));
    }

    @Transactional
    public AuthResponse refresh(String refreshTokenRaw) {
        if (!jwtUtil.validateToken(refreshTokenRaw)) {
            throw new TokenExpiredException("Refresh token is invalid or has expired. Please log in again.");
        }
        Long userId = jwtUtil.getUserIdFromToken(refreshTokenRaw);
        String hash = hashToken(refreshTokenRaw);

        // ── Reuse Detection ──────────────────────────────────────────────────
        // If the JWT signature is valid but the hash is NOT in the DB, the token
        // was already consumed (rotated out). Two possible explanations:
        //   1. Attacker stole an old token (RT1) after the user rotated to RT2,
        //      and is now replaying RT1.
        //   2. Attacker stole RT2, used it first, so the user's RT2 is now gone.
        // In either case we cannot tell who is legitimate — so we invalidate ALL
        // active sessions for this user. Both the attacker and the real user are
        // forced to log in again. This is the standard "refresh token family"
        // reuse-detection strategy (RFC 6749 / OAuth 2.0 best practices).
        Optional<RefreshToken> storedOpt = refreshTokenRepository.findByTokenHash(hash);
        if (storedOpt.isEmpty()) {
            refreshTokenRepository.deleteByUserId(userId); // wipe every session for this user
            throw new TokenExpiredException(
                    "Suspicious activity detected: refresh token already used. " +
                    "All sessions invalidated. Please log in again.");
        }

        RefreshToken stored = storedOpt.get();
        if (stored.getExpiresAt().isBefore(Instant.now())) {
            refreshTokenRepository.delete(stored);
            throw new TokenExpiredException("Refresh token has expired. Please log in again.");
        }
        User user = userRepository.findById(userId).orElseThrow(() -> new IllegalArgumentException("User not found"));

        String newAccess = jwtUtil.generateAccessToken(user.getId(), user.getEmail());

        // rotateRefreshToken returns the SAME token string when more than half its
        // lifetime remains (capping stolen-token exposure without churning tokens).
        // When it IS the same, we must NOT delete + re-insert — doing so in a single
        // Hibernate session would violate the UNIQUE constraint on token_hash because
        // Hibernate batches writes and the DELETE may not reach the DB before the INSERT.
        // Only swap the DB record when the JWT itself has actually been regenerated.
        String newRefresh = jwtUtil.rotateRefreshToken(refreshTokenRaw, user.getId(), user.getEmail());
        if (newRefresh.equals(refreshTokenRaw)) {
            // Token not rotated — existing DB record is still valid, keep it as-is.
            log.debug("Refresh token reused (midpoint not reached) for userId={}", userId);
        } else {
            // Token rotated — replace the old DB record with the new one.
            refreshTokenRepository.delete(stored);
            refreshTokenRepository.flush();   // flush DELETE to DB before INSERT
            saveRefreshToken(user.getId(), newRefresh);
            log.debug("Refresh token rotated for userId={}", userId);
        }

        return AuthResponse.of(newAccess, newRefresh, jwtUtil.getAccessExpirationSeconds(), toUserDto(user));
    }

    public Optional<UserDto> getCurrentUser(Long userId) {
        return userRepository.findById(userId).map(this::toUserDto);
    }

    public Optional<UserDto> getUserById(Long id) {
        return userRepository.findById(id).map(this::toUserDto);
    }

    public List<UserDto> listUsers() {
        return userRepository.findAllByOrderByNameAsc().stream().map(this::toUserDto).toList();
    }

    private void saveRefreshToken(Long userId, String refreshTokenRaw) {
        RefreshToken rt = new RefreshToken();
        rt.setUserId(userId);
        rt.setTokenHash(hashToken(refreshTokenRaw));
        rt.setExpiresAt(Instant.now().plusSeconds(jwtUtil.getRefreshExpirationSeconds()));
        refreshTokenRepository.save(rt);
    }

    private static String hashToken(String token) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(token.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : digest) sb.append(String.format("%02x", b));
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException(e);
        }
    }

    private UserDto toUserDto(User user) {
        return new UserDto(user.getId(), user.getName(), user.getEmail(), user.getCreatedAt());
    }
}
