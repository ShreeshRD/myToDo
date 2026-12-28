import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MdAdd, MdOpenInNew, MdExpandMore, MdPlaylistAdd, MdChevronLeft, MdChevronRight, MdDeleteOutline } from 'react-icons/md';
import { recycleBoardItem, popOutSubtask, addBoardTickets, configureBoard, getBoards, saveTicket } from '../service';
import { useStopwatch } from '../contexts/StopwatchContext';
import { formatTimeTaken } from '../lib/dateHelpers';
import { formatMinutes } from '../lib/taskHelpers';
import { HeatmapGrid } from './Heatmap';
import '../styles/ProjectBoards.css';

const boardDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' });

const labels = { BACKLOG: 'Backlog', TODO: 'Todo', IN_PROGRESS: 'In progress', PAUSED: 'Paused', DONE: 'Done' };
const stages = Object.keys(labels) as Status[];
function readCollapsed(boardId: string): Status[] {
    try {
        const saved = JSON.parse(localStorage.getItem('board-collapsed:' + boardId) ?? '[]');
        return Array.isArray(saved) ? stages.filter(stage => saved.includes(stage)) : [];
    } catch {
        return [];
    }
}
const priorities = ['No priority', 'Low', 'Medium', 'High'];
type Status = keyof typeof labels;
type Check = { title: string; done: boolean; points?: number | null };
type Draft = {
    parentId?: string | null; id?: string; version?: number; resume?: boolean; title: string; notes: string; status: Status;
    estimatedMinutes: number | null; priority: number; checklist: Check[];
};
type Ticket = Draft & { laneOrder?: number | null; id: string; ticketNumber: number; lastDoneAt?: number | null; timeTaken: number };
type Board = { id: string; project: string | null; archivedName?: string; enabled: boolean; doneCounts?: Record<string, number>; tickets: Ticket[] };
type BoardResponse = Omit<Board, 'tickets'> & { tickets: (Omit<Ticket, 'checklist'> & { checklist: string })[] };
type Timer = { active: { id: string; ticketId: string } | null; elapsed: number; sync(): Promise<void> };

const points = [10, 30, 60];
function pointLabel(n: number) {
    return n === 1 ? '1 point' : n + ' points';
}

function leafPoints(minutes?: number | null) {
    return !minutes || minutes <= 10 ? 1 : minutes <= 30 ? 2 : 3;
}

function ticketPoints(ticket: Draft, children: Ticket[] = []): number {
    if (!ticket.checklist.length && !children.length) return leafPoints(ticket.estimatedMinutes);
    return ticket.checklist.reduce((sum,c) => sum + (c.points || 1), 0)
        + children.reduce((sum,t) => sum + ticketPoints(t), 0);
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

function CheckPoints({title, value, change}: {title: string; value?: number | null; change(n: number): void}) {
    return <select className="pb-check-points" aria-label={'Points for ' + title} value={value || 1}
        onChange={e => change(Number(e.target.value))}>
        {points.map((minutes,i) => <option key={minutes} value={i+1}>{i+1} {i ? 'pts' : 'pt'}</option>)}
    </select>;
}

function TrashButton({name, onClick, disabled}: {name: string; onClick(): void; disabled?: boolean}) {
    return <button type="button" className="pb-trash" disabled={disabled} onClick={onClick}
        title="Move to Recycle Bin" aria-label={'Delete ' + name}><MdDeleteOutline aria-hidden="true"/></button>;
}

function TicketEditor({ draft, running, close, save, busy, error, tickets, updateChild, recycle }: {
    recycle(ticket: Draft, index?: number, done?: () => void): void;
    updateChild(t: Ticket): void;
    tickets: Ticket[];
    draft: Draft; running: boolean; close(): void; save(value: Draft): void; busy: boolean; error: string;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [status, setStatus] = useState(draft.status);
    const [checks, setChecks] = useState(draft.checklist);
    const [entry, setEntry] = useState('');
    const [entryPoints, setEntryPoints] = useState(1);
    const children = draft.id ? tickets.filter(t => t.parentId === draft.id) : [];
    const [estimate, setEstimate] = useState(points[leafPoints(draft.estimatedMinutes) - 1]);
    const hasParts = children.length > 0 || checks.length > 0 || !!entry.trim();
    useEffect(() => { dialog.current?.showModal(); }, []);
    function withEntry() {
        return entry.trim() ? [...checks, { title: entry.trim(), done: false, points: entryPoints }] : checks;
    }
    function add() {
        setChecks(withEntry());
        setEntry('');
        setEntryPoints(1);
    }
    return <dialog className="pb-editor" ref={dialog} aria-label="Ticket editor" onCancel={event => busy ? event.preventDefault() : close()}>
        <form onSubmit={event => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            save({
                parentId: draft.parentId ?? null,
                id: draft.id, version: draft.version, title: String(data.get('title')).trim(),
                notes: String(data.get('notes')), priority: Number(data.get('priority')),
                status, resume: data.has('resume'), checklist: withEntry(),
                estimatedMinutes: estimate
            });
        }}>
            <fieldset disabled={busy}>
            <div className="pb-editor-title">
                <input autoFocus aria-label="Title" name="title" placeholder={'Add item to ' + labels[status]}
                    required pattern=".*\S.*" maxLength={200} defaultValue={draft.title}/>
                {draft.id && <TrashButton name={draft.title} onClick={() => recycle(draft)}/>}
            </div>
            <div className="pb-meta">
                {draft.id && <select aria-label="Status" name="status" value={status} onChange={e => setStatus(e.target.value as Status)}>
                    {stages.map(s => <option key={s} value={s}>{labels[s]}</option>)}
                </select>}
                <select aria-label="Priority" name="priority" defaultValue={draft.priority}>
                    {priorities.map((p,i) => <option key={p} value={i}>{p}</option>)}
                </select>
                {hasParts ? <strong title="Subtask total" aria-label="Subtask total">
                    {pointLabel(ticketPoints({...draft, checklist:withEntry()}, children))}</strong>
                    : <select aria-label="Points" name="estimate" value={estimate} onChange={e => setEstimate(Number(e.target.value))}>
                        {points.map((minutes,i) => <option key={minutes} value={minutes}>{pointLabel(i + 1)} ({formatMinutes(minutes)})</option>)}
                    </select>}
            </div>
            {draft.id && draft.status === 'IN_PROGRESS' && status === 'IN_PROGRESS' && !running &&
                <label><input type="checkbox" name="resume" /> Switch timer to this ticket</label>}
            <details open={!!draft.notes}>
                <summary>{draft.notes ? 'Description' : 'Add description'}</summary>
                <textarea name="notes" aria-label="Description" rows={2} defaultValue={draft.notes}/>
            </details>
            <div className="pb-sublist">
                {children.map(child => <div className="pb-line" key={child.id}>
                    <label title={labels[child.status]}><input type="checkbox" checked={child.status === 'DONE'}
                        onChange={e => updateChild({...child,status:e.target.checked ? 'DONE' : 'TODO'})}/>
                        <span>{child.title}</span></label>
                    {child.checklist.length ? <small>{pointLabel(ticketPoints(child))}</small> :
                        <CheckPoints title={child.title} value={ticketPoints(child)}
                            change={n => updateChild({...child,estimatedMinutes:points[n-1]})}/>}
                    <TrashButton name={child.title} onClick={() => recycle(child)}/>
                </div>)}
                {checks.map((check,i) => <div key={i} className="pb-line">
                    <label><input type="checkbox" checked={check.done} onChange={() =>
                        setChecks(checks.map(c => c === check ? {...c, done: !c.done} : c))}/>
                        <span>{check.title}</span></label>
                    <CheckPoints title={check.title} value={check.points} change={points =>
                        setChecks(checks.map(c => c === check ? {...c, points} : c))}/>
                    <TrashButton name={check.title} onClick={() => {
                        const remove = () => setChecks(checks.filter(c => c !== check));
                        if (i < draft.checklist.length) recycle(draft, i, remove);
                        else remove();
                    }}/>
                </div>)}
            </div>
            <div className="pb-line pb-entry">
                <input maxLength={200} placeholder="Add a subtask" aria-label="New subtask" value={entry} onChange={e => setEntry(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}/>
                <CheckPoints title="new subtask" value={entryPoints} change={setEntryPoints}/>
                <button type="button" aria-label="Add subtask" disabled={!entry.trim()} onClick={add}><MdAdd/></button>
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
    const [dragging, setDragging] = useState<Ticket>();
    const [target, setTarget] = useState<string>();
    const [historyPage, setHistoryPage] = useState(0);
    const [expanded, setExpanded] = useState<string[]>([]);
    const [collapsedByBoard, setCollapsedByBoard] = useState<Record<string, Status[]>>({});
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
    const boardId = board?.id;
    const savedPanels = useMemo(() => boardId ? readCollapsed(boardId) : [], [boardId]);
    const collapsed = boardId ? collapsedByBoard[boardId] ?? savedPanels : [];

    function togglePanel(status: Status) {
        if (!boardId) return;
        const next = collapsed.includes(status) ? collapsed.filter(s => s !== status) : [...collapsed, status];
        setCollapsedByBoard(prev => ({...prev, [boardId]: next}));
        try {
            localStorage.setItem('board-collapsed:' + boardId, JSON.stringify(next));
        } catch {
            // Keep the panel usable when browser storage is disabled.
        }
    }

    const groups = useMemo(() => {
        const map = new Map<string, Ticket[]>();
        for (const t of board?.tickets || []) {
            if (!t.parentId) continue;
            if (!map.has(t.parentId)) map.set(t.parentId, []);
            map.get(t.parentId)!.push(t);
        }
        return map;
    }, [board]);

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
    async function change(action?: () => Promise<unknown>, keepEditor = false) {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            await action?.();
            if (!keepEditor) edit(undefined);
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
    const save = (ticket: Draft) => board && change(async () => {
        await saveTicket(board.id, ticket);
        if (ticket.status === 'DONE' && !ticket.parentId) setHistoryPage(0);
        const parent = ticket.parentId;
        if (parent) setExpanded(prev => prev.includes(parent) ? prev : [...prev, parent]);
    });
    function recycle(ticket: Draft, index?: number, done?: () => void) {
        if (!board || !ticket.id) return;
        const keep = index !== undefined || ticket.id !== draft?.id;
        change(async () => {
            const updated = await recycleBoardItem(board.id, ticket.id, ticket.version, index);
            if (index !== undefined && draft?.id === ticket.id) {
                edit(current => current && {...current, version: updated.version, checklist: JSON.parse(updated.checklist)});
                done?.();
            }
        }, keep);
    }
    function dragProps(ticket: Ticket) {
        return {
            draggable: !busy,
            onDragStart(event: React.DragEvent) {
                event.dataTransfer.setData('text/plain', ticket.id);
                event.dataTransfer.effectAllowed = 'move';
                setDragging(ticket);
            },
            onDragEnd: clearDrag
        };
    }
    function clearDrag() {
        setDragging(undefined);
        setTarget(undefined);
    }
    const move = (ticket: Ticket, status: Status) => {
        if (ticket.status !== status) save({...ticket, status});
    };
    return <section className="project-boards">
        <header className="pb-header">
            <div className="pb-row">
            <h1>Boards</h1>
            {boards && <select aria-label="Software project" disabled={busy || !project} value={project || ''} onChange={e => { select(e.target.value); setHistoryPage(0); }}>
                {!project && <option value="">No software projects</option>}
                {projects.map(p => <option key={p}>{p}</option>)}
            </select>}
            </div>
            <div role="group" aria-label="Daily completed points across all boards">
                <HeatmapGrid currentDate={boardDate.format(new Date())} countFor={(date: string) => totals[date] || 0}
                    label={(count: number) => count === 1 ? 'point completed across all boards' : 'points completed across all boards'} />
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
                const matching = board.tickets.filter(t => !t.parentId && t.status === status);
                const lastPage = Math.max(0, Math.ceil(matching.length / 3) - 1);
                const page = Math.min(historyPage, lastPage);
                const cards = status === 'DONE' ? matching.sort((a, b) =>
                    (b.lastDoneAt ?? 0) - (a.lastDoneAt ?? 0) || b.ticketNumber - a.ticketNumber
                ).slice(page * 3, page * 3 + 3) : matching;
                const position = (t: Ticket) => t.laneOrder ?? (status === 'DONE' ? -(t.lastDoneAt ?? t.ticketNumber) : t.ticketNumber);
                cards.sort((a,b) => position(a) - position(b));
                const title = labels[status];
                const folded = collapsed.includes(status);
                return <section key={status} className={folded ? 'pb-folded' : ''} aria-label={title}
                    onDragOver={e => {
                        if (!dragging) return;
                        e.preventDefault();
                        setTarget(undefined);
                    }} onDrop={e => {
                        e.preventDefault();
                        clearDrag();
                        if (!dragging) return;
                        if (dragging.parentId) save({...dragging, parentId: null, status});
                        else move(dragging, status);
                    }}>
                    <div className="pb-lane-head">
                        <h3>{title}</h3>
                        {!folded && <>
                            <button title="Add item" aria-label={'Add item to ' + title} disabled={busy}
                                onClick={() => edit({title:'', notes:'', priority:1, status, estimatedMinutes:10, checklist:[]})}><MdAdd/></button>
                            <button title="Bulk add" aria-label={'Bulk add to ' + title} disabled={busy}
                                onClick={() => setBulk(status)}><MdPlaylistAdd/></button>
                        </>}
                        <button aria-expanded={!folded} title={folded ? 'Expand' : 'Collapse'}
                            aria-label={(folded ? 'Expand ' : 'Collapse ') + title}
                            onClick={() => togglePanel(status)}>
                            {folded ? <MdChevronRight/> : <MdChevronLeft/>}
                        </button>
                    </div>
                    <small className="pb-count">{!folded && status === 'DONE' && lastPage > 0 ?
                        <span className="pb-pages">
                            <button aria-label="Newer done tickets" disabled={!page} onClick={() => setHistoryPage(page - 1)}><MdChevronLeft/></button>
                            {page * 3 + 1}–{page * 3 + cards.length} of {matching.length}
                            <button aria-label="Older done tickets" disabled={page === lastPage} onClick={() => setHistoryPage(page + 1)}><MdChevronRight/></button>
                        </span> : matching.length}</small>
                    {!folded && <div className="pb-stack">{cards.map(t => {
                        const children = groups.get(t.id) || [];
                        const total = t.checklist.length + children.length;
                        const complete = t.checklist.filter(c => c.done).length + children.filter(c => c.status === 'DONE').length;
                        const open = expanded.includes(t.id);
                        const update = (index: number, patch: Partial<Check>) => save({...t,
                            checklist: t.checklist.map((c,i) => i === index ? {...c, ...patch} : c)});
                        const canGroup = dragging && dragging.id !== t.id && dragging.parentId !== t.id && !groups.has(dragging.id);
                        return <article key={t.id} className={target === t.id ? 'pb-ticket pb-drop' : 'pb-ticket'}
                            onDragOver={e => {
                                if (!dragging) return;
                                e.stopPropagation();
                                if (!canGroup) {
                                    setTarget(undefined);
                                    return;
                                }
                                e.preventDefault();
                                setTarget(t.id);
                            }}
                            onDragLeave={e => {
                                if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) {
                                    setTarget(current => current === t.id ? undefined : current);
                                }
                            }}
                            onDrop={e => {
                                if (!dragging) return;
                                e.preventDefault();
                                e.stopPropagation();
                                clearDrag();
                                if (!canGroup) return;
                                save({...dragging, parentId: t.id});
                            }}>
                            <button type="button" className="pb-card" aria-label={t.title} disabled={busy} onClick={() => edit(t)}
                                {...dragProps(t)}>
                                <span className="pb-title">{t.title}</span>
                                <span className="pb-row">
                                    {t.priority > 0 && <small>{priorities[t.priority]}</small>}
                                    <small>{active?.ticketId === t.id && <span title="Timer running" aria-label="Timer running">&#9679; </span>}{formatTimeTaken(t.timeTaken + (active?.ticketId === t.id ? elapsed : 0))}</small>
                                    <small>{pointLabel(ticketPoints(t,children))}</small>
                                </span>
                            </button>
                            <TrashButton name={t.title} disabled={busy} onClick={() => recycle(t)}/>
                            {total > 0 && <button className="pb-expand" aria-expanded={open}
                                aria-label={(open ? 'Collapse' : 'Expand') + ' subtasks for ' + t.title}
                                onClick={() => setExpanded(prev => open ? prev.filter(id => id !== t.id) : [...prev,t.id])}>
                                <MdExpandMore/><span>{complete}/{total} subtasks</span>
                                <span className="pb-meter"><span style={{width: (100 * complete / total) + '%'}}/></span>
                            </button>}
                            {open && total > 0 && <fieldset className="pb-details" disabled={busy}>
                                {t.checklist.map((c,i) => <div className="pb-part" key={i}>
                                    <label><input type="checkbox" checked={c.done} onChange={() => update(i,{done:!c.done})}/>
                                        <span>{c.title}</span></label>
                                    <CheckPoints title={c.title} value={c.points} change={points => update(i,{points})}/>
                                    <TrashButton name={c.title} onClick={() => recycle(t,i)}/>
                                    <button className="pb-pop" title="Pop out as a ticket" aria-label={'Pop out ' + c.title}
                                        onClick={() => change(() => popOutSubtask(board.id, t.id, t.version, i))}>
                                        <MdOpenInNew aria-hidden="true" size={16}/></button>
                                </div>)}
                                {children.map(child => <div className="pb-part" key={child.id}>
                                    <div className="pb-linked">
                                    <input type="checkbox" aria-label={'Complete ' + child.title} checked={child.status === 'DONE'}
                                        onChange={e => move(child, e.target.checked ? 'DONE' : 'TODO')}/>
                                    <button className="pb-child" aria-label={child.title} {...dragProps(child)} onClick={() => edit(child)}>
                                        {active?.ticketId === child.id && <span aria-label="Timer running">&#9679; </span>}
                                        {child.title}
                                    </button>
                                    {child.checklist.length ? <small>{pointLabel(ticketPoints(child))}</small> :
                                        <CheckPoints title={child.title} value={ticketPoints(child)}
                                            change={n => save({...child,estimatedMinutes:points[n-1]})}/>}
                                    </div>
                                    <select aria-label={'Status for ' + child.title} value={child.status}
                                        onChange={e => move(child,e.target.value as Status)}>
                                        {stages.map(s => <option key={s} value={s}>{labels[s]}</option>)}
                                    </select>
                                    <TrashButton name={child.title} onClick={() => recycle(child)}/>
                                    <button className="pb-pop" title="Pop out as a ticket" aria-label={'Pop out ' + child.title} onClick={() => save({...child,parentId:null})}>
                                        <MdOpenInNew aria-hidden="true" size={16}/></button>
                                </div>)}
                            </fieldset>}
                        </article>;
                    })}</div>}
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
        {draft && board && <TicketEditor recycle={recycle} updateChild={child => change(() => saveTicket(board.id, child), true)}
            tickets={board.tickets} draft={draft} running={active?.ticketId === draft.id} close={() => edit(undefined)} save={save} busy={busy} error={error}/>}
    </section>;
}
