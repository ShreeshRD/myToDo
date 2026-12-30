# Frontend (Next.js)

## Purpose

Own all Next.js frontend code: components, contexts, hooks, utilities, app router pages, and styling.

## Ownership

All files under `frontend-next/`.

## Local Contracts

- The Recycle Bin lists recently deleted tasks across project filters. Restore uses the server's deletion timestamp, refreshes task lists, and leaves timers stopped. A task cannot be restored after seven days.

- Today and Upcoming collect completed tasks in a collapsed Done section with completed/total counts by scheduled date. Keep them in capacity calculations and outside drag indices.
- Today and Upcoming show a three-hour daily capacity bar. Green shows free time, orange shows pending work and turquoise shows completed work. Prefer `estimatedMinutes`, otherwise round positive `timeTaken` milliseconds up to whole minutes. Hide the bar when no tasks have either value. Exclude overdue tasks.

- Next.js App Router (`app/` directory)
- TypeScript for new files; JavaScript for existing
- Context-based state management (`TaskContext`, `UIContext`, `StopwatchContext`)
- Direct sync with Spring Boot backend via REST API (configured in `lib/constants.js`)
- Sidebar project names and order are stored in the database. The first client initializes a missing list from its legacy `todo-projects` browser storage (or defaults); subsequent clients load the database list.
- Task rows open `TaskDetailDrawer` (notes, checklist, metadata, activity); checklist counts live in `TaskContext` (`subtaskCounts`) and refresh after checklist mutations
- Recurrence is server-side: completing a task returns `nextTask` from the backend and the hook inserts it into local state (no client-side repeat math)
- Pushing a task ("not in my hands") is available from the row checkbox (right-click), the row context menu (`Push…`), and the detail drawer. `PushTaskPopup` requires a reason, defaults the destination to the task date `+1` day, offers `+1d / +3d / +1w` chips relative to the task date, and submits with `Ctrl/Cmd+Enter` (guarded against double-submit while saving); rows show a `Pushed N×` badge and an inline warning when un-completing keeps an active deferred copy
- Task detail Notes persist on blur and on drawer close (Escape/outside click), not only blur — unmount must not drop the draft
- In the glass theme, the task detail drawer lets background colors show through while blurring calendar text behind it.
- Sidebar Goals and Skills entries are native buttons (`aria-current` for the active view) so they are keyboard-reachable
- Global heatmap (`Heatmap`) counts only `longTerm` completions; callers may pass `tasksByDate` for a per-skill heatmap (skill occurrences only)
- Goals live in the Goals view (`GoalsView`/`GoalDetail`): metric/roadmap/reps modes, Today strip only for goals with tasks today. The Skills view (`SkillsView`/`SkillDetail`) owns practice logging and the per-skill heatmap. `CreateTaskPopup` lets users set or clear a task's optional skill independently of its goal. Completing a linked task prompts for minutes and rating when it has no tracked time or estimate
- Tests in `__tests__/` using Jest
- Recurring tasks: the backend creates the next occurrence on completion; `updateField` resolves to the backend's `{ status, item, nextItem }` and `useTaskManagement.updateTask` adds `nextItem` to the view. Never create occurrences in the frontend

## Work Guidance

- New components: place in `components/`, add to the closest parent that renders them
- New contexts: add to `contexts/`, document in `lib/registry.tsx` if global provider
- New hooks: add to `hooks/`
- New utilities: add to `lib/`
- Styling: all colours, radii, spacing, shadows and motion come from the design tokens in `styles/tokens.scss` (spec: `plan/design-system.md`). Themes switch with `<html data-theme="light|dark|glass">` (set by `hooks/useUIState.js`), so use `var(--token)` and avoid per-theme `.dark` / `.glass` overrides. MUI widgets follow the tokens through `components/MuiThemeBridge.js`. Scope component styles to the component's root class; never style bare elements (`li`, `button`) globally
- Task checkbox: `CustomCheckbox` with `priority={task.priority}` renders the design-system priority ring; project colours come from `lib/projectColors.js`
- Reminders: a task reminds at `taskDate + assignedTime − reminderMinutesBefore` (`lib/reminders.js`). `components/ReminderCenter.js` + `hooks/useReminders.js` fire an in-app toast and, when permitted, a desktop notification while a tab is open; fired reminders are remembered in `localStorage` (`reminders-fired`). Browsers cannot notify for closed tabs without a push server, so Android is the always-on path
- Cross-day drag-and-drop and same-day reorder logic live in component + `lib/dateHelpers.js`
- In Upcoming, dropping on a current or future date header, capacity bar or gap above the first row inserts at index zero without joining a group. Pointer targeting lives in `Upcoming.js` and `lib/upcomingGroups.js`.

## Ports

- Dev & Prod: **3001** (`-p 3001` in `package.json`)

## Commands

- **Dev (watch):** `cd frontend-next && npm run dev`        (port 3001)
- **Dev (default port):** `cd frontend-next && npx next dev`
- **Build (static export):** `cd frontend-next && npm run build`
- **Prod run (standalone):** `cd frontend-next && npm start`

## Verification

- `cd frontend-next && npm run lint`
- `cd frontend-next && npm run test` (17/17) and `npm run test:integration` (24/24 incl. integration)

## Child DOX Index

None

Boards use their own software project list from the boards API, independent of sidebar projects.
Collapsed lanes persist per board ID in browser local storage. Keep toggles usable when storage is unavailable.
New board tickets default to Low. Show priority alongside time and points below the card title.
Manage boards handles creation, disabling and restoration. Cards use the lane for status, with changes via drag and drop or the ticket editor.
Multiple tickets can stay In progress. Show the running timer indicator without Start or Pause buttons. Switch timers via the ticket editor.
