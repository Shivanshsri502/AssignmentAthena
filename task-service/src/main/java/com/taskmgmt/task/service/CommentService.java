package com.taskmgmt.task.service;

import com.taskmgmt.task.dto.CommentDto;
import com.taskmgmt.task.dto.CreateCommentRequest;
import com.taskmgmt.task.entity.Comment;
import com.taskmgmt.task.entity.Task;
import com.taskmgmt.task.repository.CommentRepository;
import com.taskmgmt.task.repository.TaskRepository;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Handles comment creation on tasks. Only project members may view or post comments,
 * enforcing the project access model where membership is required to participate.
 */
@Service
public class CommentService {

    private final TaskRepository taskRepository;
    private final CommentRepository commentRepository;
    private final ProjectService projectService;

    public CommentService(TaskRepository taskRepository, CommentRepository commentRepository,
                          ProjectService projectService) {
        this.taskRepository = taskRepository;
        this.commentRepository = commentRepository;
        this.projectService = projectService;
    }

    @Transactional(readOnly = true)
    public Page<CommentDto> listByTask(Long taskId, Long userId, Pageable pageable) {
        Task task = taskRepository.findById(taskId).orElseThrow(() -> new IllegalArgumentException("Task not found"));
        projectService.requireMembership(task.getProject().getId(), userId);
        return commentRepository.findByTaskIdOrderByCreatedAtDesc(taskId, pageable)
                .map(c -> new CommentDto(c.getId(), c.getContent(), c.getAuthorId(), c.getTask().getId(), c.getCreatedAt()));
    }

    @Transactional
    public CommentDto create(Long taskId, CreateCommentRequest request, Long userId) {
        Task task = taskRepository.findById(taskId).orElseThrow(() -> new IllegalArgumentException("Task not found"));
        // Only project members may comment
        projectService.requireMembership(task.getProject().getId(), userId);
        Comment comment = new Comment();
        comment.setContent(request.content());
        comment.setTask(task);
        comment.setAuthorId(userId);
        task.getComments().add(comment);
        taskRepository.save(task);
        return new CommentDto(comment.getId(), comment.getContent(), comment.getAuthorId(), taskId, comment.getCreatedAt());
    }
}
