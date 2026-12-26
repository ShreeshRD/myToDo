package com.myapp.todo;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.CrudRepository;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

public interface TodoItemRepository extends CrudRepository<TodoItem, Long> {
    List<TodoItem> findByInProgressTrue();
    java.util.Optional<TodoItem> findByBoardIdAndTaskDate(String boardId, LocalDate taskDate);
    List<TodoItem> findByBoardId(String boardId);

    // Hibernate adds an undeclared alias to SQLite bulk updates with SQLRestriction.
    // Use explicit SQL for these writes and enforce visibility in each statement.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = "update todo_item set deleted_at_ms = :now, in_progress = false where id = :id and deleted_at_ms is null")
    int recycle(@Param("id") Long id, @Param("now") long now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = "update todo_item set archived_project = true where complete = true and category in (:names) and deleted_at_ms is null")
    int archiveProjects(@Param("names") java.util.Set<String> names);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = """
            update todo_item set category = :newName, archived_project = null
            where category = :oldName and deleted_at_ms is null
            and (complete = false or coalesce(archived_project, false) = false)
            """)
    int renameProject(@Param("oldName") String oldName, @Param("newName") String newName);

    List<TodoItem> findByCategoryAndCompleteFalse(String category);

    List<TodoItem> findByTaskDate(LocalDate taskDate);

    List<TodoItem> findByPushedFromId(Long pushedFromId);

    List<TodoItem> findByGoalId(Long goalId);

    List<TodoItem> findBySkillId(Long skillId);

    long countByGoalIdAndCompleteTrue(Long goalId);

    /**
     * Completes a task only if it is still open. Returns 1 when this caller
     * claimed the completion, 0 if it was already complete (or missing).
     * Used by push so concurrent requests cannot both create a deferred clone.
     */
    @Modifying
    @Transactional
    @Query(nativeQuery = true, value = """
            update todo_item set complete = true, completed_at = :completedAt, in_progress = false
            where id = :id and complete = false and deleted_at_ms is null
            """)
    int markCompleteIfOpen(@Param("id") Long id, @Param("completedAt") LocalDateTime completedAt);
}
