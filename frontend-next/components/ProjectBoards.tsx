import { useCallback, useEffect, useRef, useState } from 'react';
import { configureBoard, getBoards, saveTicket } from '../service';
import { useStopwatch } from '../contexts/StopwatchContext';
import { formatTimeTaken } from '../lib/dateHelpers';
import { formatMinutes } from '../lib/taskHelpers';
import '../styles/ProjectBoards.css';

const labels = { BACKLOG: 'Backlog', TODO: 'Todo', IN_PROGRESS: 'In progress', PAUSED: 'Paused', DONE: 'Done' };
const stages = Object.keys(labels) as Status[];
const priorities = ['No priority', 'Low', 'Medium', 'High'];
type Status = keyof typeof labels;
type Check = { title: string; done: boolean };
type Draft = {
    id?: string; version?: number; title: string; notes: string; status: Status;
    estimatedMinutes: number | null; priority: number; checklist: Check[];
};
type Ticket = Draft & { id: string; ticketNumber: number; timeTaken: number };
type Board = { id: string; project: string | null; archivedName?: string; enabled: boolean; tickets: Ticket[] };
type BoardResponse = Omit<Board, 'tickets'> & { tickets: (Omit<Ticket, 'checklist'> & { checklist: string })[] };
type Timer = { active: { id: string; ticketId: string } | null; elapsed: number; sync(): Promise<void> };

function TicketEditor({ draft, close, save, busy, error }: {
    draft: Draft; close(): void; save(value: Draft): void; busy: boolean; error: string;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [checks, setChecks] = useState(draft.checklist);
    const [entry, setEntry] = useState('');
    const estimate = draft.estimatedMinutes || 0;
    useEffect(() => { dialog.current?.showModal(); }, []);
    function withEntry() {
        return entry.trim() ? [...checks, { title: entry.trim(), done: false }] : checks;
    }
    function add() {
        setChecks(withEntry());
        setEntry('');
    }
    return <dialog ref={dialog} aria-label="Ticket editor" onCancel={event => busy ? event.preventDefault() : close()}>
        <form onSubmit={event => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            save({
                id: draft.id, version: draft.version, title: String(data.get('title')).trim(),
                notes: String(data.get('notes')), priority: Number(data.get('priority')),
                status: data.get('status') as Status, checklist: withEntry(),
                estimatedMinutes: Number(data.get('hours')) * 60 + Number(data.get('minutes')) || null
            });
        }}>
            <fieldset disabled={busy}>
            <h2>{draft.id ? 'Edit ticket' : 'New ticket'}</h2>
            <label>Title<input autoFocus name="title" required pattern=".*\S.*" maxLength={200} defaultValue={draft.title}/></label>
            <label>Description<textarea name="notes" rows={4} defaultValue={draft.notes}/></label>
            <div className="pb-row">
                <label>Status<select name="status" defaultValue={draft.status}>
                    {stages.map(s => <option key={s} value={s}>{labels[s]}</option>)}
                </select></label>
                <label>Priority<select name="priority" defaultValue={draft.priority}>
                    {priorities.map((p,i) => <option key={p} value={i}>{p}</option>)}
                </select></label>
            </div>
            <div className="pb-row">
                <label>Estimated hours<input name="hours" type="number" min={0} max={99999} defaultValue={Math.floor(estimate / 60)}/></label>
                <label>Minutes<input name="minutes" type="number" min={0} max={59} defaultValue={estimate % 60}/></label>
            </div>
            <strong>Subtasks</strong>
            {checks.map((check,i) => <div key={i} className="pb-row">
                <label><input type="checkbox" checked={check.done} onChange={() =>
                    setChecks(checks.map(c => c === check ? {...c, done: !c.done} : c))}/> {check.title}</label>
                <button type="button" aria-label={'Remove ' + check.title} onClick={() => setChecks(checks.filter(c => c !== check))}>×</button>
            </div>)}
            <div className="pb-row">
                <input placeholder="Add a subtask" aria-label="New subtask" value={entry} onChange={e => setEntry(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}/>
                <button type="button" onClick={add}>Add</button>
            </div>
            {error && <p role="alert">{error}</p>}
            <footer className="pb-row">
                <button type="button" onClick={close}>Cancel</button>
                <button className="pb-primary" disabled={busy}>Save ticket</button>
            </footer>
            </fieldset>
        </form>
    </dialog>;
}

export default function ProjectBoards({ projects, refreshTasks }: { projects: string[]; refreshTasks(): Promise<boolean> }) {
    const { active, elapsed, sync } = useStopwatch() as unknown as Timer;
    const [boards, setBoards] = useState<Board[]>();
    const [selection, select] = useState('');
    const [draft, edit] = useState<Draft>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const request = useRef(0);
    const project = projects.includes(selection) ? selection : projects[0];
    const board = boards?.find(b => b.project === project);

    const reload = useCallback(async () => {
        const seq = ++request.current;
        const data = await getBoards();
        if (seq === request.current) setBoards(data.map((b: BoardResponse) => ({
            ...b, tickets: b.tickets.map(t => ({ ...t, checklist: JSON.parse(t.checklist || '[]') }))
        })));
    }, []);
    useEffect(() => {
        reload().catch(() => setError('Could not load boards. Please retry.'));
    }, [reload, active?.id, projects]);
    async function change(action?: () => Promise<unknown>) {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            await action?.();
            edit(undefined);
            const [, refreshed] = await Promise.all([reload(), refreshTasks(), sync()]);
            if (refreshed === false) setError('Task lists could not be refreshed. Retry to sync them.');
        } catch {
            setError('Could not confirm changes. Reopen the ticket to check its latest version.');
            await reload().catch(() => {});
        } finally {
            setBusy(false);
        }
    }
    const save = (ticket: Draft) => board && change(() => saveTicket(board.id, ticket));
    const move = (ticket: Ticket, status: Status) => {
        if (ticket.status !== status) save({...ticket, status});
    };
    return <section className="project-boards">
        <header className="pb-row">
            <h1>Boards</h1>
            <select aria-label="Project" disabled={busy} value={project || ''} onChange={e => select(e.target.value)}>
                {projects.map(p => <option key={p}>{p}</option>)}
            </select>
            {board?.enabled && <>
                <button disabled={busy} onClick={() => change(() => configureBoard(project, false))}
                    title="Pause work and hide this board. Tickets will be preserved.">Disable board</button>
                <button className="pb-primary" disabled={busy} onClick={() => edit({
                    title: '', notes: '', priority: 0, status: 'TODO', estimatedMinutes: null, checklist: []
                })}>+ New ticket</button>
            </>}
        </header>
        {error && !draft && <p role="alert">{error} <button onClick={() => change()}>Retry</button></p>}
        {!boards ? !error && <p>Loading boards…</p> : !project ? <p>Create a project in the sidebar to get started.</p> :
            !board?.enabled ? <div className="pb-empty">
                <h2>{project}</h2>
                <p>Track tickets across days. Starting work adds a completed entry to Today with the time you spend.</p>
                <button className="pb-primary" disabled={busy} onClick={() => change(() => configureBoard(project, true))}>Enable board</button>
                {!board && boards.filter(b => b.project === null).map(b =>
                    <p key={b.id}><button disabled={busy} onClick={() => change(() => configureBoard(project, true, b.id))}>
                        Restore {b.archivedName || 'board'} ({b.id.slice(0, 6)}) into {project}
                    </button></p>)}
            </div> :
            <div className="pb-lanes">{stages.map(status => {
                const cards = board.tickets.filter(t => t.status === status);
                return <section key={status} onDragOver={e => e.preventDefault()} onDrop={e => {
                    e.preventDefault();
                    const ticket = board.tickets.find(t => t.id === e.dataTransfer.getData('text/plain'));
                    if (ticket) move(ticket, status);
                }}>
                    <h3>{labels[status]} <small>{cards.length}</small></h3>
                    {cards.map(t => <article key={t.id} draggable={!busy} onDragStart={e => e.dataTransfer.setData('text/plain', t.id)}>
                        <small>#{t.ticketNumber} · {priorities[t.priority]}</small>
                        <button className="pb-title" disabled={busy} onClick={() => edit(t)}>{t.title}</button>
                        {!!t.checklist.length && <small>{t.checklist.filter(c => c.done).length}/{t.checklist.length} subtasks · </small>}
                        <small>{formatTimeTaken(t.timeTaken + (active?.ticketId === t.id ? elapsed : 0))}
                            {t.estimatedMinutes && ' / ' + formatMinutes(t.estimatedMinutes)}</small>
                        <div className="pb-row">
                            <select aria-label={'Status for ' + t.title} disabled={busy} value={status} onChange={e => move(t, e.target.value as Status)}>
                                {stages.map(s => <option key={s} value={s}>{labels[s]}</option>)}
                            </select>
                            {status !== 'DONE' && <button disabled={busy} onClick={() => move(t, status === 'IN_PROGRESS' ? 'PAUSED' : 'IN_PROGRESS')}>
                                {status === 'IN_PROGRESS' ? 'Pause' : 'Start'}</button>}
                        </div>
                    </article>)}
                </section>;
            })}</div>}
        {draft && <TicketEditor draft={draft} close={() => edit(undefined)} save={save} busy={busy} error={error}/>}
    </section>;
}
