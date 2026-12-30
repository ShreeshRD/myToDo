package com.myapp.todo;

import com.myapp.todo.dto.SyncResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

/**
 * Offline-client sync: clients pull changes since a cursor and push full task
 * snapshots. Conflicts resolve per task by last write wins on {@code updatedAt},
 * the client's edit time; the pull cursor runs on {@code syncedAt}, the server's
 * write time, so a late push of an old edit still reaches every other client.
 *
 * Deleted tasks are hidden from Hibernate (recycle bin) or gone (purged), so
 * tombstones are read with SQL from both places.
 */
@Service
public class SyncService {

    private static final Logger logger = LoggerFactory.getLogger(SyncService.class);

    private final TodoItemRepository repository;
    private final TodoService todoService;
    private final RecycleBinService recycleBin;
    private final JdbcTemplate jdbc;

    public SyncService(TodoItemRepository repository, TodoService todoService,
            RecycleBinService recycleBin, JdbcTemplate jdbc) {
        this.repository = repository;
        this.todoService = todoService;
        this.recycleBin = recycleBin;
        this.jdbc = jdbc;
    }

    /** A deleted task. The id and deletedAt are null once it has been purged from the recycle bin. */
    private record Gone(String uuid, long updatedAt, Long id, Long deletedAt) {}

    public SyncResponse changesSince(long since) {
        // Cursor is taken before the query so a write racing the read is re-sent next pull
        long serverTime = System.currentTimeMillis();
        List<TodoItem> items = new ArrayList<>(repository.findBySyncedAtGreaterThan(since));
        jdbc.query("""
                select uuid, updated_at from todo_item where deleted_at_ms is not null and uuid is not null and synced_at > ?
                union all
                select uuid, updated_at from sync_tombstone where synced_at > ?
                """, rs -> {
            items.add(tombstone(rs.getString("uuid"), rs.getLong("updated_at")));
        }, since, since);
        return new SyncResponse(serverTime, items);
    }

    /**
     * Applies client snapshots and returns the stored version of each, plus any
     * next occurrences created because a recurring task was completed. Each task
     * commits on its own; repeating a push is harmless.
     */
    public SyncResponse push(List<TodoItem> incoming) {
        long serverTime = System.currentTimeMillis();
        List<TodoItem> result = new ArrayList<>();
        if (incoming == null) {
            return new SyncResponse(serverTime, result);
        }
        for (TodoItem in : incoming) {
            if (in.getUuid() != null && !in.getUuid().isBlank()) {
                result.addAll(apply(in, serverTime));
            }
        }
        logger.info("Sync push applied {} items", incoming.size());
        return new SyncResponse(serverTime, result);
    }

    // One at a time: overlapping pushes of a new task must not both find it missing and insert it
    private synchronized List<TodoItem> apply(TodoItem in, long serverTime) {
        String uuid = in.getUuid();
        long editedAt = in.getUpdatedAt() == null ? 0 : in.getUpdatedAt();

        Optional<TodoItem> existing = repository.findByUuid(uuid);
        if (existing.isPresent()) {
            TodoItem stored = existing.get();
            if (editedAt <= (stored.getUpdatedAt() == null ? 0 : stored.getUpdatedAt())) {
                return List.of(stored); // Server copy is newer; the client adopts it
            }
            if (in.isDeleted() && stored.getBoardId() == null) {
                todoService.deleteTask(stored.getId());
                repository.stampClientEdit(uuid, editedAt);
                return List.of(tombstone(uuid, editedAt));
            }
            return todoService.applySyncUpdate(stored.getId(), in, editedAt);
        }

        Optional<Gone> gone = findGone(uuid);
        if (gone.isPresent() && (in.isDeleted() || editedAt <= gone.get().updatedAt())) {
            return List.of(tombstone(uuid, Math.max(editedAt, gone.get().updatedAt())));
        }
        if (in.isDeleted()) {
            return List.of(tombstone(uuid, editedAt)); // Created and deleted before the first sync
        }
        if (gone.isPresent()) {
            // Undone on the client, or edited there after it was deleted elsewhere
            Gone row = gone.get();
            if (row.id() != null) {
                try {
                    recycleBin.restore(row.id(), row.deletedAt());
                } catch (ResponseStatusException e) {
                    return List.of(tombstone(uuid, editedAt)); // Expired; about to be purged
                }
                return todoService.applySyncUpdate(row.id(), in, editedAt);
            }
            jdbc.update("delete from sync_tombstone where uuid = ?", uuid);
        }
        return todoService.applySyncInsert(in, in.getUpdatedAt() == null ? serverTime : editedAt);
    }

    private Optional<Gone> findGone(String uuid) {
        return jdbc.query("""
                select uuid, updated_at, id, deleted_at_ms from todo_item where uuid = ? and deleted_at_ms is not null
                union all
                select uuid, updated_at, null, null from sync_tombstone where uuid = ?
                """, (rs, row) -> {
            long id = rs.getLong("id");
            boolean purged = rs.wasNull();
            return new Gone(rs.getString("uuid"), rs.getLong("updated_at"),
                    purged ? null : id, purged ? null : rs.getLong("deleted_at_ms"));
        }, uuid, uuid).stream().findFirst();
    }

    private static TodoItem tombstone(String uuid, long updatedAt) {
        TodoItem item = new TodoItem();
        item.setUuid(uuid);
        item.setUpdatedAt(updatedAt);
        item.setDeleted(true);
        return item;
    }
}
