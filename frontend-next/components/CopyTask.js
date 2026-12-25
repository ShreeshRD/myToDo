import React, { useEffect, useRef, useState } from 'react';
import { getTaskForCopy, getSubtasks, getTaskEvents } from '../service';
import { taskMarkdown } from '../lib/taskMarkdown';

export default function CopyTask({ id, menu, onClose }) {
    const [label, setLabel] = useState('Copy for AI');
    const timer = useRef();
    useEffect(() => () => clearTimeout(timer.current), []);

    async function copy(e) {
        const draft = e.currentTarget.closest('.task-detail-drawer')?.querySelector('.drawer-description')?.value;
        clearTimeout(timer.current);
        setLabel('Copying…');
        try {
            const [task, rows, events] = await Promise.all([getTaskForCopy(id), getSubtasks(id), getTaskEvents(id)]);
            if (draft !== undefined) task.description = draft;
            await navigator.clipboard.writeText(taskMarkdown(task, rows, events));
            setLabel('Copied!');
            timer.current = setTimeout(() => { setLabel('Copy for AI'); onClose?.(); }, menu ? 700 : 1800);
        } catch {
            setLabel('Copy failed · Retry');
        }
    }

    return <button type="button" className={menu ? 'menu-item copy-task' : 'drawer-edit'}
        disabled={label === 'Copying…'} aria-live="polite" onClick={copy}>{label}</button>;
}
