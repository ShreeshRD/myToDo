package com.myapp.todo;

import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.CrudRepository;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@org.springframework.data.rest.core.annotation.RepositoryRestResource(exported = false)
public interface TodoItemRepository extends CrudRepository<TodoItem, Long> {
    List<TodoItem> findByInProgressTrue();
    java.util.Optional<TodoItem> findByBoardIdAndTaskDate(String boardId, LocalDate taskDate);
    List<TodoItem> findByBoardId(String boardId);

    // Hibernate adds an undeclared alias to SQLite bulk updates with SQLRestriction.
    // Use explicit SQL for these writes and enforce visibility in each statement.
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = "update todo_item set deleted_at_ms = :now, in_progress = false, updated_at = :now, synced_at = :now where id = :id and deleted_at_ms is null")
    int recycle(@Param("id") Long id, @Param("now") long now);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = "update todo_item set archived_project = true where complete = true and category in (:names)")
    int archiveProjects(@Param("names") java.util.Set<String> names);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = """
            update todo_item set category = :newName, archived_project = null,
                updated_at = :#{T(java.lang.System).currentTimeMillis()}, synced_at = :#{T(java.lang.System).currentTimeMillis()}
            where category = :oldName
            and (complete = false or coalesce(archived_project, false) = false)
            """)
    int renameProject(@Param("oldName") String oldName, @Param("newName") String newName);

    @Modifying(flushAutomatically = true)
    @Query(nativeQuery = true, value = """
            update todo_item set category = 'None'
            where category = :category and complete = false and deleted_at_ms is not null
            """)
    int unassignRecycled(@Param("category") String category);

    @Modifying(flushAutomatically = true)
    @Query(nativeQuery = true, value = """
            update todo_item set goal_id = null, roadmap_order = null, task_date = :today, day_order = 1
            where goal_id = :goal and deleted_at_ms is not null and roadmap_order is not null
            and task_date is null and complete = false
            """)
    int detachRecycledDrafts(@Param("goal") Long goal, @Param("today") String today);

    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query(nativeQuery = true, value = """
            update todo_item set roadmap_order = (select max(roadmap_order) from todo_item
                where pushed_from_id = :id and deleted_at_ms is not null and complete = false)
            where id = :id and roadmap_order is null and deleted_at_ms is null
            """)
    int reclaimRecycledStep(@Param("id") Long id);

    @Modifying
    @Query(nativeQuery = true, value = """
            update todo_item set pushed_from_id = null, chain_root_id = null,
                roadmap_order = case when complete = false then null else roadmap_order end
            where pushed_from_id = :id and deleted_at_ms is not null
            """)
    int unlinkRecycledCopies(@Param("id") Long id);

    @Transactional
    default int releaseRecycledCopies(Long id) {
        reclaimRecycledStep(id);
        return unlinkRecycledCopies(id);
    }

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
            update todo_item set complete = true, completed_at = :completedAt, in_progress = false,
                updated_at = :#{T(java.lang.System).currentTimeMillis()}, synced_at = :#{T(java.lang.System).currentTimeMillis()}
            where id = :id and complete = false and deleted_at_ms is null
            """)
    int markCompleteIfOpen(@Param("id") Long id, @Param("completedAt") LocalDateTime completedAt);

    java.util.Optional<TodoItem> findByUuid(String uuid);

    List<TodoItem> findBySyncedAtGreaterThan(Long since);

    /** Records when a sync client made its edit, for last write wins; includes recycled rows. */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Transactional
    @Query(nativeQuery = true, value = "update todo_item set updated_at = :editedAt, synced_at = :#{T(java.lang.System).currentTimeMillis()} where uuid = :uuid")
    int stampClientEdit(@Param("uuid") String uuid, @Param("editedAt") long editedAt);

    /** Call before permanently deleting a row, so sync clients still learn it is gone. */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query(nativeQuery = true, value = """
            insert into sync_tombstone (uuid, updated_at, synced_at)
            select t.uuid, :#{T(java.lang.System).currentTimeMillis()}, :#{T(java.lang.System).currentTimeMillis()} from todo_item t
            where t.id = :id and t.uuid is not null
            and not exists (select 1 from sync_tombstone s where s.uuid = t.uuid)
            """)
    int recordTombstone(@Param("id") Long id);
}
