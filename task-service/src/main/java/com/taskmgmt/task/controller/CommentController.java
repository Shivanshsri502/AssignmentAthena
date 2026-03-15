package com.taskmgmt.task.controller;

import com.taskmgmt.task.dto.CommentDto;
import com.taskmgmt.task.dto.CreateCommentRequest;
import com.taskmgmt.task.service.CommentService;
import jakarta.validation.Valid;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/**
 * Exposes REST APIs for adding and viewing comments on tasks.
 */
@RestController
@RequestMapping("/api/tasks")
public class CommentController {

    private final CommentService commentService;

    public CommentController(CommentService commentService) {
        this.commentService = commentService;
    }

    @GetMapping("/{taskId}/comments")
    public ResponseEntity<Page<CommentDto>> list(
            @PathVariable Long taskId,
            @RequestParam(defaultValue = "0") int page,
            @RequestParam(defaultValue = "10") int size,
            Authentication auth) {
        Long userId = (Long) auth.getPrincipal();
        Pageable pageable = PageRequest.of(page, size);
        return ResponseEntity.ok(commentService.listByTask(taskId, userId, pageable));
    }

    @PostMapping("/{taskId}/comments")
    public ResponseEntity<CommentDto> create(
            @PathVariable Long taskId,
            @Valid @RequestBody CreateCommentRequest request,
            Authentication auth) {
        Long userId = (Long) auth.getPrincipal();
        return ResponseEntity.ok(commentService.create(taskId, request, userId));
    }
}
