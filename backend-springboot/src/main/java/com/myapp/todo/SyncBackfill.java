package com.myapp.todo;

import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Gives rows created before sync existed a uuid, timestamps and explicit deleted
 * flag, then makes uuid unique.
 */
@Component
public class SyncBackfill implements ApplicationRunner {

    private static final Logger logger = LoggerFactory.getLogger(SyncBackfill.class);

    private final TodoItemRepository repository;
    private final JdbcTemplate jdbc;

    public SyncBackfill(TodoItemRepository repository, JdbcTemplate jdbc) {
        this.repository = repository;
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        long now = System.currentTimeMillis();
        int count = 0;
        for (TodoItem item : repository.findAll()) {
            if (item.getUuid() != null && item.getUpdatedAt() != null && item.getSyncedAt() != null) {
                continue;
            }
            if (item.getUuid() == null) {
                item.setUuid(UUID.randomUUID().toString());
            }
            if (item.getUpdatedAt() == null) {
                item.setUpdatedAt(now);
            }
            if (item.getSyncedAt() == null) {
                // Stamped now, not copied from updatedAt, so every client's next pull picks the row up
                item.setSyncedAt(now);
            }
            item.setDeleted(item.isDeleted());
            repository.save(item);
            count++;
        }
        if (count > 0) {
            logger.info("Backfilled sync metadata on {} tasks", count);
        }
        ensureUniqueUuid();
    }

    /**
     * Two overlapping pushes of the same new task would otherwise both insert, and
     * every later lookup of that uuid would fail. With the index the second insert
     * is rejected and the client's retry finds the first.
     */
    private void ensureUniqueUuid() {
        try {
            jdbc.execute("CREATE UNIQUE INDEX IF NOT EXISTS ux_todo_item_uuid ON todo_item (uuid)");
        } catch (DataAccessException e) {
            logger.error("Could not make todo_item.uuid unique; duplicate uuids may already exist: {}",
                    e.getMessage());
        }
    }
}
