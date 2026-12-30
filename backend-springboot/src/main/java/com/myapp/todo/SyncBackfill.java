package com.myapp.todo;

import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.dao.DataAccessException;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Gives rows created before sync existed a uuid and timestamps, then makes uuid
 * unique. Uses SQL so rows in the recycle bin are covered too.
 */
@Component
public class SyncBackfill implements ApplicationRunner {

    private static final Logger logger = LoggerFactory.getLogger(SyncBackfill.class);

    private final JdbcTemplate jdbc;

    public SyncBackfill(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public void run(ApplicationArguments args) {
        long now = System.currentTimeMillis();
        List<Object[]> missing = jdbc.query("select id from todo_item where uuid is null",
                (rs, row) -> new Object[] { UUID.randomUUID().toString(), rs.getLong("id") });
        if (!missing.isEmpty()) {
            jdbc.batchUpdate("update todo_item set uuid = ? where id = ?", missing);
            logger.info("Backfilled sync ids on {} tasks", missing.size());
        }
        // Stamped now, not copied from updated_at, so every client's next pull picks the row up
        jdbc.update("""
                update todo_item set updated_at = coalesce(updated_at, ?), synced_at = coalesce(synced_at, ?)
                where updated_at is null or synced_at is null
                """, now, now);
        moveOldTombstonesToRecycleBin(now);
        ensureUniqueUuid();
    }

    /** Early Android builds shipped with a backend that marked deletions in a "deleted" column. */
    private void moveOldTombstonesToRecycleBin(long now) {
        Boolean hasColumn = jdbc.execute((ConnectionCallback<Boolean>) connection -> {
            try (var columns = connection.getMetaData().getColumns(connection.getCatalog(), null, null, null)) {
                while (columns.next()) {
                    if ("todo_item".equalsIgnoreCase(columns.getString("TABLE_NAME"))
                            && "deleted".equalsIgnoreCase(columns.getString("COLUMN_NAME"))) {
                        return true;
                    }
                }
                return false;
            }
        });
        if (Boolean.TRUE.equals(hasColumn)) {
            // Clearing the old flag keeps a later restore from being undone at the next start
            int moved = jdbc.update("""
                    update todo_item set deleted_at_ms = coalesce(deleted_at_ms, updated_at, ?), deleted = null
                    where deleted = true
                    """, now);
            if (moved > 0) logger.info("Moved {} deleted tasks to the recycle bin", moved);
        }
    }

    /**
     * Two overlapping pushes of the same new task would otherwise both insert, and
     * every later lookup of that uuid would fail.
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
