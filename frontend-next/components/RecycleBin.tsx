'use client';

import { useEffect, useState } from 'react';
import { timerChanged } from '../lib/inProgressTimer';
import { MdOutlineDelete, MdRestore } from 'react-icons/md';
import { listRecycledBoardItems, listRecycledTasks, restoreTask } from '../service';
import '../styles/recycleBin.scss';

type Entry = {
    id: number | string;
    kind?: 'Ticket' | 'Subtask';
    name: string;
    category: string | null;
    taskDate: string | null;
    complete: boolean;
    deletedAt: number;
    expiresAt: number;
};

const timestamp = new Intl.DateTimeFormat(undefined, {
    month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
});

export default function RecycleBin({ refreshTasks }: { refreshTasks: () => Promise<boolean> }) {
    const [entries, setEntries] = useState<Entry[] | null>(null);
    const [loadError, setLoadError] = useState('');
    const [attempt, setAttempt] = useState(0);
    const [restoring, setRestoring] = useState<number | string | null>(null);
    const [notice, setNotice] = useState('');

    useEffect(() => {
        let active = true;
        Promise.allSettled([listRecycledTasks(), listRecycledBoardItems()]).then(([tasks, boards]) => {
            if (!active) return;
            const missing = [];
            const rows: Entry[] = [];
            if (tasks.status === 'fulfilled') rows.push(...tasks.value);
            else missing.push('tasks');
            if (boards.status === 'fulfilled') rows.push(...boards.value);
            else missing.push('board items');
            setLoadError(missing.length ? 'Could not load deleted ' + missing.join(' or ') + '.' : '');
            setEntries(rows.sort((a,b) => b.deletedAt - a.deletedAt));
        });
        return () => { active = false; };
    }, [attempt]);

    useEffect(() => {
        if (!entries?.length) return;
        const next = Math.min(...entries.map(row => row.expiresAt));
        const timer = setTimeout(() => {
            setEntries(rows => rows?.filter(row => row.expiresAt > Date.now()) ?? null);
        }, Math.max(0, next - Date.now()));
        return () => clearTimeout(timer);
    }, [entries]);

    async function restore(entry: Entry) {
        setRestoring(entry.id);
        setNotice('');
        let gone = false;
        try {
            await restoreTask(entry.id, entry.deletedAt);
        } catch (error) {
            gone = (error as { response?: { status?: number } })?.response?.status === 410;
            if (!gone) {
                setNotice('Could not restore this item. Please try again.');
                setRestoring(null);
                return;
            }
            setAttempt(n => n + 1);
        }
        timerChanged();
        setEntries(rows => rows?.filter(row => row.id !== entry.id) ?? null);
        const refreshed = await refreshTasks().catch(() => false);
        if (gone) setNotice(refreshed ? 'This item expired or was already restored.' : 'Reload to refresh your task lists.');
        else setNotice(refreshed ? `Restored “${entry.name}”.` : 'Item restored. Reload to refresh your task lists.');
        setRestoring(null);
    }

    return (
        <section className="recycle-bin" aria-labelledby="bin-heading">
            <h1 id="bin-heading">Recycle Bin</h1>
            <p>Tasks, tickets and subtasks can be restored for 7 days.</p>
            {notice && <p role="status" className="bin-notice">{notice}</p>}
            {loadError && <p role="alert">{loadError} <button onClick={() => setAttempt(n => n + 1)}>Retry</button></p>}
            {!entries ? <p role="status">Loading deleted tasks…</p> :
            entries.length === 0 && !loadError ? <div className="bin-empty">
                <MdOutlineDelete aria-hidden="true" size={36} />
                <strong>Your Recycle Bin is empty</strong>
            </div> : entries.map(entry => (
                <article key={entry.id}>
                    <div>
                        <h2>{entry.name}</h2>
                        <p>{[entry.category !== 'None' && entry.category, entry.kind || entry.taskDate || 'Unscheduled',
                            entry.complete && 'Completed'].filter(Boolean).join(' · ')}</p>
                        <p>Deleted {timestamp.format(entry.deletedAt)} · Expires {timestamp.format(entry.expiresAt)}</p>
                    </div>
                    <button disabled={restoring !== null} onClick={() => restore(entry)} aria-label={`Restore ${entry.name}`}>
                        <MdRestore aria-hidden="true" size={18} />
                        {restoring === entry.id ? 'Restoring…' : 'Restore'}
                    </button>
                </article>
            ))}
        </section>
    );
}
