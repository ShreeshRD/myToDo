# Backend (Spring Boot)

## Purpose

Own all Spring Boot backend code: REST API, data layer, configuration, and deployment artifacts.

## Ownership

All files under `backend-springboot/`.

## Local Contracts

- New bulk and popped-out board tickets default to Low (1). Preserve explicit priorities, including No priority (0).

- `TodoItem.estimatedMinutes` stores an optional positive integer, independent of tracked milliseconds. Update or patch `estimatedMinutes` with a whole number of minutes. Blank text, `"null"` and nonpositive integers clear it. Recurring tasks and deferred copies inherit the explicit estimate.

- Java 21 required
- Package root: `com.myapp.todo`
- Controller → Service → Repository pattern
- JPA entities map to SQLite (`todo-dev.db` for dev; `/run/media/arch/HDD/My Docs/todo.db` on Linux or `D:/My Docs/todo.db` on Windows for prod). Override `todo.prod.database` when needed.
- REST endpoints serve the frontend via JSON
- Cross-origin requests from frontend are configured in `WebConfig`; allowed origins come from `app.cors.allowed-origin-patterns` (env `APP_CORS_ALLOWED_ORIGIN_PATTERNS`)
- Query endpoints: `/todo/query`, `/todo/count`, `/todo/item/{id}`, `/todo/projects`
- The ordered sidebar project list is stored separately in `ProjectList`: `POST /todo/project-list/initialize` imports a browser list only if no database list exists; `PUT /todo/project-list` checks the previous ordered names before adding or reordering. Removal uses `remove` and `deleteIncomplete` in the same transaction as task changes.
- Multi-field task edits use `POST /todo/patch/{id}` (JSON map) so a task keeps its ID; the single-field `/todo/update` remains for simple mutations
- Embedded checklists use `Subtask` (`taskId`, `title`, `done`, `sortOrder`): `GET/POST /todo/subtasks/{taskId}`, `PATCH/DELETE /todo/subtasks/item/{id}`, `POST /todo/subtasks/{taskId}/reorder`, `GET /todo/subtasks/counts/all` for task-row badges
- Push ("not in my hands") uses `POST /todo/push?id=&reason=&date=`: atomically claims completion via `markCompleteIfOpen` (only one concurrent push wins), records a `PUSHED` event, and creates a deferred clone on `date` (default `+1` day) carrying `category`, `name`, `priority`, `longTerm`, `description`, repeat settings and only unchecked subtasks. Both rows share `chainRootId`; the clone has `pushedFromId` and both keep `pushCount`. On any failure after the claim, the original is restored to open (and the clone removed if created) so the client can retry. Push never creates a recurrence occurrence — the clone is the next occurrence
- Re-opening a pushed task (`complete=false`) deletes its deferred clone only while that clone is untouched (not complete, no `timeTaken`, no events beyond `CREATED`, no checked subtasks); otherwise the clone is kept and `TodoOperationResult.warning` is set. If deferred-copy cleanup fails, the reopen is rolled back (task stays complete) and an error is returned so a retry can finish
- Task deletion hides the task, checklist and events for seven days using `deleted_at_ms`. `GET /todo/recycle-bin` lists recoverable tasks. `POST /todo/recycle-bin/{id}/restore?deletedAt=...` restores the same ID and rejects stale or expired requests. Cleanup runs at startup and every 15 minutes. Internal compensation and deferred-copy cleanup remain permanent.
- Completion sets `completedAt` and must never overwrite `assignedTime` (scheduled time)
- Completing a recurring task generates the next occurrence on the backend (`nextTask` on `TodoOperationResult`); duplicate same name/project/day rows suppress creation. Push bypasses this path on purpose
- `LegacyDataBackfill` fills `createdAt`/`completedAt` for pre-existing rows on startup
- Query filtering is in-memory in `TodoService`; acceptable for the current dataset size. Unbounded `/todo/query` sorts with a null-safe date comparator (undated backlog first on asc) so mixed dated/undated rows cannot NPE
- Timeline `TaskEvent` writes are best-effort on add/patch/push: a failed event row never fails the committed mutation or skips recurrence/cleanup
- Do not wrap `save(...)` of a new entity in an outer `@Transactional` when the method also reads first: SQLite then holds a read lock while Hibernate's table-sequence generator commits on a second connection, which fails with `SQLITE_BUSY`. Keep `@Transactional` for delete-only methods (`TodoService.deleteTask`, `SubtaskService`, `TaskEventService`, `GoalService.complete`)
- Goals/skills: `Goal` entity (`kind` `GOAL|SKILL`, `mode` `METRIC|ROADMAP|REPS`). REST under `/todo/goals` (CRUD, complete/reopen, linked goal tasks, roadmap steps/reorder). Linking a task via `goalId` forces `longTerm=true` after every patch regardless of field order. The independent optional `skillId` links a task to a skill and carries forward on push and recurrence. Completing an open skill-linked task records practice atomically using tracked milliseconds, estimated minutes or the submitted practiceMinutes and practiceRating. Automatic entries have an optional rating. Skills reject roadmap steps. Deletion clears task links and the deleted skill's `SkillOccurrence` rows
- Roadmap steps are goal-linked tasks with `roadmapOrder`; undated incomplete steps are a hidden draft outside `ROADMAP` mode and are deleted when a non-roadmap goal completes. `reorderRoadmap` validates the full id set (no duplicates, no foreign ids) before writing any order
- Skills: `SkillOccurrence` (`goalId`, `date`, `durationMinutes` 1–5 rating required). REST: `GET/POST /todo/skills/{skillId}/occurrences`, `PATCH/DELETE /todo/skills/occurrences/{id}`. Occurrences never become tasks and never feed the global heatmap. `GoalView.occurrenceCount` is populated only for `kind=SKILL`
- Activity timeline: `TaskEvent` via `GET /todo/events/{taskId}` (created/completed/uncompleted/pushed/edited)

- `reminderMinutesBefore` is relative to `assignedTime`. Recurring occurrences and deferred copies carry both when a reminder is set
- `repeatType` is stored as an enum ordinal: never reorder `RepeatPattern` constants, only append

## Sync (offline clients)

- `GET /todo/sync/changes?since=` returns `{serverTime, items}`: every task written after `since`, including `deleted=true` tombstones. Clients send `serverTime` back as the next `since`
- `POST /todo/sync/push` takes `{items}`, full snapshots keyed by `uuid` with the client's `updatedAt`. A snapshot applies only if its `updatedAt` is newer. The response holds the stored version of each task plus any next occurrences created
- `updatedAt` is the edit time and decides conflicts; `syncedAt` is the server write time and drives the cursor, so an old offline edit pushed late still reaches other clients. `syncedAt` is not in the JSON
- `TodoItem.stampSync` sets both on every entity write. Native SQL that changes a synced field must set `updated_at` and `synced_at` itself
- Pushes go through `TodoService.applySyncUpdate`/`applySyncInsert`, so timers, timeline events, recurrence and deferred copies behave as they do on the web. `timeTaken` and `inProgress` are never taken from a client. Board history is read-only: the client gets the server copy back. Completing a skill task from a phone without a known duration logs no practice
- A deletion on a phone moves the task to the recycle bin; a newer edit restores it. Purges and other permanent deletes must leave a row in `sync_tombstone` (`recordTombstone` before `deleteById`)
- Do not make `SyncService.push` transactional: see the SQLite note above
- `SyncBackfill` fills `uuid`/`updatedAt`/`syncedAt` at startup, moves rows from the old `deleted` column to the recycle bin, and creates the unique index on `uuid`

## Work Guidance

- New endpoints: add controller method, service method, repository method, DTO if needed
- Entity changes: update entity, repository, and any dependent services/controllers
- Configuration changes: document in `application.properties` comments or this doc
- DTOs live in `dto/` subpackage when named types are needed beyond the entity

## Ports

- Dev: **8000** (`server.port=8000` in `application.properties`)
- Prod: **5555** (`application-prod.properties`)
- Build prod with - SPRING_PROFILES_ACTIVE=prod java -jar target/todo-0.0.1-SNAPSHOT.jar`

## Commands

- **Dev (hot-reload):** `cd backend-springboot && ./mvnw spring-boot:run`

- **Build (JAR):** `cd backend-springboot && ./mvnw clean package`
- **Build (Uber JAR):** `cd backend-springboot && ./mvnw clean spring-boot:build-image`
- **Prod run:** `cd backend-springboot && SPRING_PROFILES_ACTIVE=prod java -jar target/todo-0.0.1-SNAPSHOT.jar`

## Verification

- `cd backend-springboot && ./mvnw clean compile`
- `cd backend-springboot && ./mvnw test`

## Child DOX Index

None

### Recycle bin and rollback

Board history and timer sessions also require a compatible backend. Never roll back only the application on a database with board data. Keep writers stopped and restore a matching pre-upgrade database and JAR together, preserving newer data separately for reconciliation. Pausing timers alone does not protect daily summaries.

Never start a pre-recycle-bin JAR against a database upgraded to include deleted_at_ms. Older builds expose retained rows as active tasks and can permanently erase their history. Before upgrading, stop writers and keep a matching JAR and SQLite backup (including any committed WAL data). On failure keep the service offline and deploy a compatible fix. If a downgrade is essential, preserve the current database separately and restore the matched pre-upgrade pair only after accounting for later writes. This applies to both Windows and Linux.

Software projects belong to boards independently of the to-do project list. New daily board summaries use category None.
Agents read production boards via `GET /todo/boards/assignments`, which skips timer expiry. The versioned work-status endpoint moves a ticket between work lanes without starting, expiring or pausing timers or touching summaries. Reject a move if the ticket itself is timed.
Switching timers preserves previous In progress tickets. Editing one only takes over the shared timer with explicit resume.
