package com.myapp.todo;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;

/**
 * Remembers a permanently deleted task, so a sync client that was offline when the
 * recycle bin was purged still removes its copy. Read and written with SQL.
 */
@Entity
public class SyncTombstone {
    @Id
    private String uuid;
    private Long updatedAt;
    private Long syncedAt;
}
