import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MdAdd, MdPlaylistAdd, MdChevronLeft, MdChevronRight, MdDeleteOutline } from 'react-icons/md';
import { addBoardTickets, configureBoard, getBoards, saveTicket } from '../service';
import { useStopwatch } from '../contexts/StopwatchContext';
import { formatTimeTaken } from '../lib/dateHelpers';
import { formatMinutes } from '../lib/taskHelpers';
import { HeatmapGrid } from './Heatmap';
import '../styles/ProjectBoards.css';

const boardDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' });

const labels = { BACKLOG: 'Backlog', TODO: 'Todo', IN_PROGRESS: 'In progress', PAUSED: 'Paused', DONE: 'Done' };
const stages = Object.keys(labels) as Status[];
const priorities = ['No priority', 'Low', 'Medium', 'High'];
type Status = keyof typeof labels;
type Check = { title: string; done: boolean };
type Draft = {
    id?: string; version?: number; resume?: boolean; title: string; notes: string; status: Status;
    estimatedMinutes: number | null; priority: number; checklist: Check[];
};
type Ticket = Draft & { laneOrder?: number | null; id: string; ticketNumber: number; lastDoneAt?: number | null; timeTaken: number };
type Board = { id: string; project: string | null; archivedName?: string; enabled: boolean; doneCounts?: Record<string, number>; tickets: Ticket[] };
type BoardResponse = Omit<Board, 'tickets'> & { tickets: (Omit<Ticket, 'checklist'> & { checklist: string })[] };
type Timer = { active: { id: string; ticketId: string } | null; elapsed: number; sync(): Promise<void> };

const points = [10, 30, 60];
function pointLabel(minutes: number) {
    const n = points.indexOf(minutes) + 1;
    return n ? n === 1 ? '1 point' : n + ' points' : formatMinutes(minutes);
}

function BulkEditor({status, close, busy, save, error}: {
    status: Status; close(): void; busy: boolean; save(titles: string[], location: string): void; error: string;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [text, setText] = useState('');
    const titles = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const invalid = titles.some(title => title.length > 200);
    useEffect(() => { dialog.current?.showModal(); }, []);
    return <dialog ref={dialog} aria-label="Bulk add" onCancel={event => busy ? event.preventDefault() : close()}>
        <form onSubmit={e => {
            e.preventDefault();
            if (titles.length && !invalid) save(titles, String(new FormData(e.currentTarget).get('location')));
        }}>
            <fieldset disabled={busy}>
                <h2>Bulk add to {labels[status]}</h2>
                <label>One item per line<textarea autoFocus rows={8} value={text} onChange={e => setText(e.target.value)}/></label>
                {invalid && <small role="alert">Each title must be 200 characters or fewer.</small>}
                <label>Location<select name="location" defaultValue="BOTTOM">
                    <option value="TOP">Top</option><option value="BOTTOM">Bottom</option>
                </select></label>
                {status === 'IN_PROGRESS' && <small>The first item will start the timer.</small>}
                {status === 'DONE' && <small>Only the latest three items appear in Done.</small>}
                {error && <p role="alert">{error}</p>}
                <footer className="pb-row">
                    <button type="button" onClick={close}>Cancel</button>
                    <button className="pb-primary" disabled={!titles.length || invalid}>Add {titles.length} {titles.length === 1 ? 'item' : 'items'}</button>
                </footer>
            </fieldset>
        </form>
    </dialog>;
}

function TicketEditor({ draft, running, close, save, busy, error }: {
    draft: Draft; running: boolean; close(): void; save(value: Draft): void; busy: boolean; error: string;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [status, setStatus] = useState(draft.status);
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
                status, resume: data.has('resume'), checklist: withEntry(),
                estimatedMinutes: Number(data.get('estimate')) || null
            });
        }}>
            <fieldset disabled={busy}>
            <h2>{draft.id ? 'Edit ticket' : 'Add item to ' + labels[status]}</h2>
            <label>Title<input autoFocus name="title" required pattern=".*\S.*" maxLength={200} defaultValue={draft.title}/></label>
            <label>Description<textarea name="notes" rows={4} defaultValue={draft.notes}/></label>
            <div className="pb-row">
                {draft.id && <label>Status<select name="status" value={status} onChange={e => setStatus(e.target.value as Status)}>
                    {stages.map(s => <option key={s} value={s}>{labels[s]}</option>)}
                </select></label>}
                <label>Priority<select name="priority" defaultValue={draft.priority}>
                    {priorities.map((p,i) => <option key={p} value={i}>{p}</option>)}
                </select></label>
            </div>
            <label>Points<select name="estimate" defaultValue={estimate}>
                <option value={0}>No estimate</option>
                {points.map(minutes => <option key={minutes} value={minutes}>{pointLabel(minutes)} ({formatMinutes(minutes)})</option>)}
                {estimate > 0 && !points.includes(estimate) && <option value={estimate}>Existing estimate ({formatMinutes(estimate)})</option>}
            </select></label>
            {draft.id && draft.status === 'IN_PROGRESS' && status === 'IN_PROGRESS' && !running &&
                <label><input type="checkbox" name="resume" /> Switch timer to this ticket</label>}
            <strong>Subtasks</strong>
            {checks.map((check,i) => <div key={i} className="pb-row pb-check">
                <label><input type="checkbox" checked={check.done} onChange={() =>
                    setChecks(checks.map(c => c === check ? {...c, done: !c.done} : c))}/>
                    <span>{check.title}</span></label>
                <button type="button" title="Remove subtask" aria-label={'Remove ' + check.title}
                    onClick={() => setChecks(checks.filter(c => c !== check))}><MdDeleteOutline aria-hidden="true"/>Remove</button>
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

export default function ProjectBoards({ refreshTasks }: { refreshTasks(): Promise<boolean> }) {
    const { active, elapsed, sync } = useStopwatch() as unknown as Timer;
    const [boards, setBoards] = useState<Board[]>();
    const [selection, select] = useState('');
    const [bulk, setBulk] = useState<Status>();
    const [collapsed, setCollapsed] = useState<Status[]>([]);
    const [draft, edit] = useState<Draft>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const request = useRef(0);
    const manager = useRef<HTMLDialogElement>(null);
    const [name, setName] = useState('');
    const projects = boards?.filter(b => b.enabled).map(b => b.project) ?? [];
    const totals = useMemo(() => {
        const days: Record<string, number> = {};
        for (const b of boards ?? []) {
            for (const [date, count] of Object.entries(b.doneCounts ?? {})) {
                days[date] = (days[date] ?? 0) + count;
            }
        }
        return days;
    }, [boards]);
    const disabled = boards?.filter(b => !b.enabled) ?? [];
    const duplicate = boards?.some(b => b.project === name.trim());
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
    }, [reload, active?.id]);
    async function change(action?: () => Promise<unknown>) {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            await action?.();
            edit(undefined);
            setBulk(undefined);
            const [, refreshed] = await Promise.all([reload(), refreshTasks(), sync()]);
            if (refreshed === false) setError('Task lists could not be refreshed. Retry to sync them.');
        } catch {
            setError('Could not confirm changes. Check the latest board and try again.');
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
        <header className="pb-header">
            <div className="pb-row">
            <h1>Boards</h1>
            {boards && <select aria-label="Software project" disabled={busy || !project} value={project || ''} onChange={e => select(e.target.value)}>
                {!project && <option value="">No software projects</option>}
                {projects.map(p => <option key={p}>{p}</option>)}
            </select>}
            </div>
            <div role="group" aria-label="Daily moves to Done across all boards">
                <HeatmapGrid currentDate={boardDate.format(new Date())} countFor={(date: string) => totals[date] || 0}
                    label={(count: number) => count === 1 ? 'move to Done across all boards' : 'moves to Done across all boards'} />
            </div>
            <div className="pb-row">
            {boards && <button disabled={busy} onClick={() => manager.current?.showModal()}>Manage boards</button>}
            </div>
        </header>
        {error && !draft && !bulk && <p role="alert">{error} <button onClick={() => change()}>Retry</button></p>}
        {!boards ? !error && <p>Loading boards...</p> : !board ? <div className="pb-empty">
                <h2>No active boards</h2>
                <p>Use Manage boards to create a software project{disabled.length > 0 ? ' or restore a disabled board' : ''} to get started.</p>
            </div> :
            <div className="pb-lanes">{stages.map(status => {
                const matching = board.tickets.filter(t => t.status === status);
                const cards = status === 'DONE' ? matching.sort((a, b) =>
                    (b.lastDoneAt ?? 0) - (a.lastDoneAt ?? 0) || b.ticketNumber - a.ticketNumber
                ).slice(0, 3) : matching;
                const position = (t: Ticket) => t.laneOrder ?? (status === 'DONE' ? -(t.lastDoneAt ?? t.ticketNumber) : t.ticketNumber);
                cards.sort((a,b) => position(a) - position(b));
                const title = labels[status];
                const folded = collapsed.includes(status);
                return <section key={status} className={folded ? 'pb-folded' : ''} aria-label={title}
                    onDragOver={e => e.preventDefault()} onDrop={e => {
                        e.preventDefault();
                        const ticket = board.tickets.find(t => t.id === e.dataTransfer.getData('text/plain'));
                        if (ticket) move(ticket, status);
                    }}>
                    <div className="pb-lane-head">
                        <h3>{title}</h3>
                        {!folded && <>
                            <button title="Add item" aria-label={'Add item to ' + title} disabled={busy}
                                onClick={() => edit({title:'', notes:'', priority:0, status, estimatedMinutes:null, checklist:[]})}><MdAdd/></button>
                            <button title="Bulk add" aria-label={'Bulk add to ' + title} disabled={busy}
                                onClick={() => setBulk(status)}><MdPlaylistAdd/></button>
                        </>}
                        <button aria-expanded={!folded} title={folded ? 'Expand' : 'Collapse'}
                            aria-label={(folded ? 'Expand ' : 'Collapse ') + title}
                            onClick={() => setCollapsed(prev => folded ? prev.filter(s => s !== status) : [...prev, status])}>
                            {folded ? <MdChevronRight/> : <MdChevronLeft/>}
                        </button>
                    </div>
                    <small className="pb-count">{cards.length < matching.length ? `Latest 3 of ${matching.length}` : matching.length}</small>
                    {!folded && <div className="pb-stack">{cards.map(t =>
                        <button type="button" className="pb-card" key={t.id} disabled={busy} onClick={() => edit(t)}
                            draggable={!busy} onDragStart={e => e.dataTransfer.setData('text/plain', t.id)}>
                            {t.priority > 0 && <small>{priorities[t.priority]}</small>}
                            <span className="pb-title">{t.title}</span>
                            {!!t.checklist.length && <small>{t.checklist.filter(c => c.done).length}/{t.checklist.length} subtasks</small>}
                            <span className="pb-row">
                                <small>{active?.ticketId === t.id && <span title="Timer running" aria-label="Timer running">&#9679; </span>}{formatTimeTaken(t.timeTaken + (active?.ticketId === t.id ? elapsed : 0))}</small>
                                {!!t.estimatedMinutes && <small>{pointLabel(t.estimatedMinutes)}</small>}
                            </span>
                        </button>)}</div>}
                </section>;
            })}</div>}
        {bulk && board && <BulkEditor status={bulk} close={() => setBulk(undefined)} busy={busy} error={error}
            save={(titles,location) => change(() => addBoardTickets(board.id,bulk,location,titles))}/>}
        <dialog ref={manager} className="pb-manager" aria-labelledby="board-manager-title" onClose={() => setName('')}>
            <div className="pb-row">
                <h2 id="board-manager-title">Manage boards</h2>
                <button aria-label="Close board manager" onClick={() => manager.current?.close()}>&times;</button>
            </div>
            <form onSubmit={e => {
                e.preventDefault();
                const next = name.trim();
                if (!next || duplicate) return;
                change(async () => {
                    await configureBoard(next, true);
                    select(next);
                    setName('');
                    manager.current?.close();
                });
            }}>
                <input aria-label="Software project name" placeholder="Software project name" maxLength={255}
                    disabled={busy} value={name} onChange={e => setName(e.target.value)} />
                <button className="pb-primary" disabled={busy || !name.trim() || duplicate}>Create board</button>
                {duplicate && <small role="alert">Project already exists</small>}
            </form>
            {error && <p role="alert">{error}</p>}
            {boards?.length === 0 && <p>No boards yet.</p>}
            {[true, false].map(enabled => {
                const group = boards?.filter(b => b.enabled === enabled && b.project !== null);
                return group?.length ? <section key={String(enabled)}>
                    <h3>{enabled ? 'Active' : 'Disabled'}</h3>
                    {group.map(b => <div className="pb-row" key={b.id}>
                        <span>{b.project}</span>
                        <button disabled={busy} aria-label={(enabled ? 'Disable ' : 'Restore ') + b.project}
                            onClick={() => change(async () => {
                                await configureBoard(b.project!, !enabled);
                                if (!enabled) select(b.project!);
                            })}>{enabled ? 'Disable' : 'Restore'}</button>
                    </div>)}
                </section> : null;
            })}
            {boards?.filter(b => b.project === null).map(b => <div className="pb-row" key={b.id}>
                <span>{b.archivedName || 'Archived board'}</span>
                <button disabled={busy || !name.trim() || duplicate} onClick={() => change(async () => {
                    const next = name.trim();
                    await configureBoard(next, true, b.id);
                    select(next);
                    setName('');
                })}>Restore as {name.trim() || 'new project'}</button>
            </div>)}
            {!!boards?.length && <small>Disabling a board pauses work and keeps its tickets.</small>}
        </dialog>
        {draft && <TicketEditor draft={draft} running={active?.ticketId === draft.id} close={() => edit(undefined)} save={save} busy={busy} error={error}/>}
    </section>;
}
