# Frontend (Next.js)

## Purpose

Own all Next.js frontend code: components, contexts, hooks, utilities, app router pages, and styling.

## Ownership

All files under `frontend-next/`.

## Local Contracts

- Next.js App Router (`app/` directory)
- TypeScript for new files; JavaScript for existing
- Context-based state management (`TaskContext`, `UIContext`, `StopwatchContext`)
- Direct sync with Spring Boot backend via REST API (configured in `lib/constants.js`)
- Sidebar project names and order are stored in the database. The first client initializes a missing list from its legacy `todo-projects` browser storage (or defaults); subsequent clients load the database list.
- Task rows open `TaskDetailDrawer` (notes, checklist, metadata, activity); checklist counts live in `TaskContext` (`subtaskCounts`) and refresh after checklist mutations
- Recurrence is server-side: completing a task returns `nextTask` from the backend and the hook inserts it into local state (no client-side repeat math)
- Pushing a task ("not in my hands") is available from the row checkbox (right-click), the row context menu (`Push…`), and the detail drawer. `PushTaskPopup` requires a reason, defaults the destination to the task date `+1` day, offers `+1d / +3d / +1w` chips relative to the task date, and submits with `Ctrl/Cmd+Enter` (guarded against double-submit while saving); rows show a `Pushed N×` badge and an inline warning when un-completing keeps an active deferred copy
- Task detail Notes persist on blur and on drawer close (Escape/outside click), not only blur — unmount must not drop the draft
- Sidebar Goals and Skills entries are native buttons (`aria-current` for the active view) so they are keyboard-reachable
- Global heatmap (`Heatmap`) counts only `longTerm` completions; callers may pass `tasksByDate` for a per-skill heatmap (skill occurrences only)
- Goals live in the Goals view (`GoalsView`/`GoalDetail`): metric/roadmap/reps modes, Today strip only for goals with tasks today. Skills live only in the Skills view (`SkillsView`/`SkillDetail`): `+1 occurrence` form (date, duration, rating 1–5), per-skill heatmap, occurrence list. Skills are filtered out of Goals, the task goal picker, and the Today strip; they never link to tasks
- Tests in `__tests__/` using Jest

## Work Guidance

- New components: place in `components/`, add to the closest parent that renders them
- New contexts: add to `contexts/`, document in `lib/registry.tsx` if global provider
- New hooks: add to `hooks/`
- New utilities: add to `lib/`
- Styling: prefer CSS modules (`.module.css`) or existing CSS/SCSS files
- Cross-day drag-and-drop and same-day reorder logic live in component + `lib/dateHelpers.js`

## Ports

- Dev & Prod: **3001** (`-p 3001` in `package.json`)

## Commands

- **Dev (watch):** `cd frontend-next && npm run dev`        (port 3001)
- **Dev (default port):** `cd frontend-next && npx next dev`
- **Build (static export):** `cd frontend-next && npm run build`
- **Prod run (standalone):** `cd frontend-next && npm start`

## Verification

- `cd frontend-next && npm run lint`
- `cd frontend-next && npm run test`

## Child DOX Index

None
