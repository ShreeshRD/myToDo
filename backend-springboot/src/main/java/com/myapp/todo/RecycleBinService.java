package com.myapp.todo;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
@EnableScheduling
public class RecycleBinService {
    static final long RETENTION = Duration.ofDays(7).toMillis();
    private final JdbcTemplate jdbc;

    public RecycleBinService(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public record Entry(long id, String name, String category, String taskDate, boolean complete,
                        long deletedAt, long expiresAt) {}

    // Native queries deliberately include rows hidden from normal Hibernate reads.
    public List<Entry> list() {
        return jdbc.query("""
                select id, name, category, task_date, complete, deleted_at_ms from todo_item
                where deleted_at_ms > ? order by deleted_at_ms desc, id desc
                """, (rs, row) -> {
            long deleted = rs.getLong("deleted_at_ms");
            return new Entry(rs.getLong("id"), rs.getString("name"), rs.getString("category"),
                    rs.getString("task_date"), rs.getBoolean("complete"), deleted, deleted + RETENTION);
        }, System.currentTimeMillis() - RETENTION);
    }

    @Transactional
    public void restore(long id, long deletedAt) {
        // Match the exact deletion so a stale tab cannot undo a subsequent delete.
        int changed = jdbc.update("""
                update todo_item set deleted_at_ms = null, updated_at = ?, synced_at = ?
                where id = ? and deleted_at_ms = ? and deleted_at_ms > ?
                """, System.currentTimeMillis(), System.currentTimeMillis(),
                id, deletedAt, System.currentTimeMillis() - RETENTION);
        if (changed != 1) throw new ResponseStatusException(HttpStatus.GONE, "Task is no longer in the recycle bin");
        // A goal or skill can be removed while the task is hidden. Give an
        // orphaned backlog step a date so the restored task remains reachable.
        jdbc.update("""
                update todo_item set goal_id = null, roadmap_order = null,
                    task_date = coalesce(task_date, ?), day_order = coalesce(day_order, 1)
                where id = ? and goal_id is not null and not exists (select 1 from goal g where g.id = todo_item.goal_id)
                """, java.time.LocalDate.now().toString(), id);
        jdbc.update("""
                update todo_item set skill_id = null, practice_occurrence_id = null
                where id = ? and skill_id is not null and not exists (select 1 from goal g where g.id = todo_item.skill_id)
                """, id);
    }

    @Transactional
    // Run the first sweep synchronously after startup migrations, before
    // scheduling background work. SQLite permits only one writer at a time.
    @EventListener(ApplicationReadyEvent.class)
    @Scheduled(initialDelayString = "PT15M", fixedDelayString = "PT15M")
    public void purgeExpired() {
        long cutoff = System.currentTimeMillis() - RETENTION;
        String expired = "select id from todo_item where deleted_at_ms <= ?";
        jdbc.update("delete from subtask where task_id in (" + expired + ")", cutoff);
        jdbc.update("delete from task_event where task_id in (" + expired + ")", cutoff);
        // Sync clients offline since the deletion still need to hear about it.
        jdbc.update("""
                insert into sync_tombstone (uuid, updated_at, synced_at)
                select t.uuid, t.updated_at, t.synced_at from todo_item t
                where t.deleted_at_ms <= ? and t.uuid is not null
                and not exists (select 1 from sync_tombstone s where s.uuid = t.uuid)
                """, cutoff);
        jdbc.update("delete from todo_item where deleted_at_ms <= ?", cutoff);
        jdbc.update("delete from board_ticket where deleted_at_ms <= ?", cutoff);
    }
}
