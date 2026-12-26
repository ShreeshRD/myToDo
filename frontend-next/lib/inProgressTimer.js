// The backend owns the active session. Wake other views after a local mutation.
export const timerChanged = () => window.dispatchEvent(new Event('todo:timer'));
