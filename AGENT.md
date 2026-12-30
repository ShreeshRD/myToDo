# DOX framework

- DOX is highly performant AGENTS.md hierarchy installed here
- Agent must follow DOX instructions across any edits

## Core Contract

- AGENTS.md files are binding work contracts for their subtrees
- Work products, source materials, instructions, records, assets, and durable docs must stay understandable from the nearest applicable AGENTS.md plus every parent AGENTS.md above it

## Read Before Editing

1. Read the root AGENTS.md
2. Identify every file or folder you expect to touch
3. Walk from the repository root to each target path
4. Read every AGENTS.md found along each route
5. If a parent AGENTS.md lists a child AGENTS.md whose scope contains the path, read that child and continue from there
6. Use the nearest AGENTS.md as the local contract and parent docs for repo-wide rules
7. If docs conflict, the closer doc controls local work details, but no child doc may weaken DOX

Do not rely on memory. Re-read the applicable DOX chain in the current session before editing.

## Update After Editing

Every meaningful change requires a DOX pass before the task is done.

Update the closest owning AGENTS.md when a change affects:

- purpose, scope, ownership, or responsibilities
- durable structure, contracts, workflows, or operating rules
- required inputs, outputs, permissions, constraints, side effects, or artifacts
- user preferences about behavior, communication, process, organization, or quality
- AGENTS.md creation, deletion, move, rename, or index contents

Update parent docs when parent-level structure, ownership, workflow, or child index changes. Update child docs when parent changes alter local rules. Remove stale or contradictory text immediately. Small edits that do not change behavior or contracts may leave docs unchanged, but the DOX pass still must happen.

## Hierarchy

- Root AGENTS.md is the DOX rail: project-wide instructions, global preferences, durable workflow rules, and the top-level Child DOX Index
- Child AGENTS.md files own domain-specific instructions and their own Child DOX Index
- Each parent explains what its direct children cover and what stays owned by the parent
- The closer a doc is to the work, the more specific and practical it must be

## Child Doc Shape

- Create a child AGENTS.md when a folder becomes a durable boundary with its own purpose, rules, responsibilities, workflow, materials, or quality standards
- Work Guidance must reflect the current standards of the project or user instructions; if there are no specific standards or instructions yet, leave it empty
- Verification must reflect an existing check; if no verification framework exists yet, leave it empty and update it when one exists

Default section order:
- Purpose
- Ownership
- Local Contracts
- Work Guidance
- Verification
- Child DOX Index

## Style

- Keep docs concise, current, and operational
- Document stable contracts, not diary entries
- Put broad rules in parent docs and concrete details in child docs
- Prefer direct bullets with explicit names
- Do not duplicate rules across many files unless each scope needs a local version
- Delete stale notes instead of explaining history
- Trim obvious statements, repeated rules, misplaced detail, and warnings for risks that no longer exist

## Closeout

1. Re-check changed paths against the DOX chain
2. Update nearest owning docs and any affected parents or children
3. Refresh every affected Child DOX Index
4. Remove stale or contradictory text
5. Run existing verification when relevant
6. Report any docs intentionally left unchanged and why

## User Preferences

### Board access

- Access only board data. Never read or modify other To Do data. Read assignments only via `GET http://127.0.0.1:5555/todo/boards/assignments` on production. If unavailable, stop and report it. The regular board list can expire personal timers.
- Build and test changes only in development. Use synthetic fixtures for tests. Do not deploy ticket changes to production.
- Work on one ticket at a time. Move it to In Progress before implementation and Paused after verification for user review. Leave Done to the user.
- Move tickets only on production using `PUT /todo/boards/{boardId}/tickets/{id}/work-status` with the current ticket version and status `IN_PROGRESS` or `PAUSED`. If unavailable or rejected, report the blocker. Never fall back to a regular ticket save, which can change personal timers and daily summaries.

### Ports

| Service | Dev | Prod |
|---|---|---|
| Frontend (Next.js) | 3001 | 3001 |
| Backend (Spring Boot) | 8000 | 5555 |

The Android app has no port; it reaches the backend at a user-configured URL (LAN IP or Tailscale, prod port 5555).

Frontend always runs on 3001. Backend dev runs on 8000, prod runs on 5555.

### Deploy

Use `./update-prod.sh` on Linux or `update-prod.cmd` / `./update-prod.ps1` on Windows to deploy prod. Both rebuild the Next.js static export and backend jar, back up existing jars in the sibling `todo-prod/backups` directory, and install the new jar. Linux restarts the `todo-backend.service` user unit. Windows uses a background Java process and `todo-prod/todo-backend.pid` for the first deployment. Run `./install-prod-service.ps1` as Administrator after that deployment to register the WinSW `todo-backend` service with delayed automatic start and restart on failure. Subsequent deploys run as Administrator, restart the service, check `/todo/count`, and restore the previous JAR if startup fails. The service JAR is in `todo-prod/service` and logs are in `todo-prod/service/logs`. Windows requires npm and Java 21 on PATH (or JAVA_HOME); Python 3 is needed only to migrate an old database.

The prod database is `/run/media/arch/HDD/My Docs/todo.db` on Linux and `D:/My Docs/todo.db` on Windows. Deploy copies the old `todo-prod/todo.db` to the new location if needed, using Python's SQLite backup after stopping the managed backend; it never overwrites an existing destination database. The destination directory and an existing production database must exist.

### Dev servers

`./dev.sh` (bash) or `.\dev.ps1` / `dev.cmd` (Windows) starts both dev servers: backend on 8000 with the dev profile and `backend-springboot/todo-dev.db`, plus the frontend on 3001. Ctrl+C stops both; if either server exits, the other is stopped too. Dev must never use prod port 5555 or the prod database.

When the user requests a durable behavior change, record it here or in the relevant child AGENTS.md

## Child DOX Index

| Domain | Path | Scope |
|---|---|---|
| Backend | `backend-springboot/AGENT.md` | Spring Boot REST API, services, data layer |
| Frontend | `frontend-next/AGENT.md` | Next.js components, contexts, hooks, utilities |
| Plan & Analysis | `plan/AGENT.md` | Implementation plans, flow analysis, project docs |
| MCP Server | `mcp/AGENT.md` | HTTP MCP bridge and tool schemas (tasks, goals, skills, subtasks) |
| Android App | `android/AGENT.md` | Native Kotlin/Compose client, offline Room store, sync with the backend, native reminders |

## Cross-Cutting Contracts

- Recurring tasks: only the backend creates next occurrences (on completion through the API or a sync push). Clients never do.
- Sync: offline clients use `/todo/sync/*` (contract in `backend-springboot/AGENT.md`). Any native SQL that changes a synced task field must also set `updated_at` and `synced_at`, and permanent deletes must leave a `sync_tombstone`.
- Reminders: `reminderMinutesBefore` on a task with `assignedTime`; the web fires them while a tab is open, Android via native alarms.
- Design: `frontend-next/styles/tokens.scss` + `plan/design-system.md` are the shared visual source of truth for web and Android.
