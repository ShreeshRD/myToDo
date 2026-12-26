'use client';

import { useEffect, useState } from 'react';
import { useStopwatch } from '../contexts/StopwatchContext';
import { clearInProgressSession } from '../lib/inProgressTimer';
import { MdOutlineDelete, MdRestore } from 'react-icons/md';
import { listRecycledTasks, restoreTask } from '../service';
import '../styles/recycleBin.scss';

type Entry = {
    id: number;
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
    const stopwatch = useStopwatch() as { removeStopwatch(id: number): void } | undefined;
    const [entries, setEntries] = useState<Entry[] | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [restoring, setRestoring] = useState<number | null>(null);
    const [notice, setNotice] = useState('');

    useEffect(() => {
        let active = true;
        listRecycledTasks().then((rows: Entry[]) => {
            if (active) setEntries(rows);
        }).catch(() => { if (active) setLoadFailed(true); });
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
                setNotice('Could not restore this task. Please try again.');
                setRestoring(null);
                return;
            }
            setAttempt(n => n + 1);
        }
        clearInProgressSession(entry.id);
        stopwatch?.removeStopwatch(entry.id);
        setEntries(rows => rows?.filter(row => row.id !== entry.id) ?? null);
        const refreshed = await refreshTasks().catch(() => false);
        if (gone) setNotice(refreshed ? 'This task expired or was already restored.' : 'Reload to refresh your task lists.');
        else setNotice(refreshed ? `Restored “${entry.name}”.` : 'Task restored. Reload to refresh your task lists.');
        setRestoring(null);
    }

    return (
        <section className="recycle-bin" aria-labelledby="bin-heading">
            <h1 id="bin-heading">Recycle Bin</h1>
            <p>Deleted tasks stay here for 7 days. Restoring a task brings back its notes, checklist and activity.</p>
            {notice && <p role="status" className="bin-notice">{notice}</p>}
            {loadFailed ? <p role="alert">Could not load deleted tasks. <button onClick={() => {
                setLoadFailed(false);
                setAttempt(n => n + 1);
            }}>Retry</button></p> : !entries ? <p role="status">Loading deleted tasks…</p> :
            entries.length === 0 ? <div className="bin-empty">
                <MdOutlineDelete aria-hidden="true" size={36} />
                <strong>Your Recycle Bin is empty</strong>
            </div> : entries.map(entry => (
                <article key={entry.id}>
                    <div>
                        <h2>{entry.name}</h2>
                        <p>{[entry.category !== 'None' && entry.category, entry.taskDate || 'Unscheduled',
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
