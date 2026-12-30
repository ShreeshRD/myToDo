# myToDo

A personal task manager: a Spring Boot + SQLite backend, a Next.js web app, a native Android app with offline sync, and an MCP server.

**Full guide:** [`plan/project-overview.md`](plan/project-overview.md) covers architecture, features, and how to run and test every part.

## Quick start

Prerequisites: Java 21 (or Docker), Node.js.

```bash
# Backend — http://localhost:8000
cd backend-springboot && ./mvnw spring-boot:run

# Web app — http://localhost:3001
cd frontend-next && npm install && npm run dev
```

No local JDK 21? Run the backend with Docker instead: `cd backend-springboot && docker compose up -d --build` (prod profile, port 5555).

## Production and operations

Windows: run both dev servers with `dev.cmd` or `.\dev.ps1` (Ctrl+C stops both).

For production deployment, run `./update-prod.sh` on Linux. On Windows, deploy once with `update-prod.cmd`, then run `./install-prod-service.ps1` from an elevated PowerShell to register the `todo-backend` service. It uses WinSW for automatic startup and restart after failures. Subsequent deployments use `update-prod.cmd` from an elevated terminal. Check status with `Get-Service todo-backend` and find service logs in the sibling `todo-prod/service/logs` directory.

### Scratchpad pages

The development and production databases are independent. On first GET of /todo/scratchpad/pages the backend copies the legacy block array from Scratchpad row 1 to the old page in row 2. Preserve row 1 for recovery. Reopening reads row 2 without migrating again. Do not delete row 2 to restore an older version. SQLite blocks legacy updates to row 1 after migration. Before a writable downgrade, stop the service, back up the database and reconcile all pages with the legacy format.

On Linux, the updater keeps the original database as todo.db.pre-cutover and redirects the old path to the active database. If two independent databases exist, reconcile them offline before restarting. Never restore a stale database with an older JAR.

POST to the same endpoint with both the previous content string and the new content string. A stale write returns HTTP 409. Copy unsaved edits before refreshing in that case. Back up the SQLite database before deploying and verify the old page against the original array, including nested toggles and completed items. Run the Scratchpad Jest suite from frontend-next with npx jest Scratchpad --runInBand.

### Idea Dump

Open Scratchpad and select Idea Dump. Each top-level block is one idea. Process Ideas submits the idea text and project names to the local backend, which tries llama.cpp at 127.0.0.1 port 8080 (OpenAI-compatible chat completions). Keep that port reserved for a trusted local model. When unavailable, the UI labels offline keyword suggestions. No cloud key is required. Only checked rows move after approval. Tasks default to today and store the source text and nested checklist states in the description. Category pages preserve the original blocks.

The approval endpoint requires the exact previous document. On a conflict, reload before retrying. ID allocation precedes the SQLite transaction to avoid Hibernate's independent sequence writer blocking on a read lock. The task, timeline entry, page updates and inbox removal commit together.

### Upcoming groups and task copying

In Upcoming, drag an open task onto the center of another to group them. Edges reorder. Drag a member out to separate it or drag the dotted grip to move open members together. The server updates group membership, date and order in one transaction. Overdue retains membership without rewriting due dates. Completed members keep their own history.

Copy for AI in the drawer and task context menu uses the same Markdown formatter. It reads task details, checklist and activity, then writes to the local clipboard. It does not contact a model.

Demo (data resets on refresh): https://shreeshrd.github.io/myToDo/
