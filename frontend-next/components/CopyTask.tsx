import React, { useEffect, useRef, useState } from 'react';
import { getTaskForCopy, getSubtasks, getTaskEvents } from '../service';
import { taskMarkdown } from '../lib/taskMarkdown';

export default function CopyTask({ id, menu, onClose }: { id: number; menu?: boolean; onClose?: () => void }) {
    const [label, setLabel] = useState('Copy for AI');
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);

    async function copy(e: React.MouseEvent<HTMLButtonElement>) {
        const draft = e.currentTarget.closest('.task-detail-drawer')?.querySelector<HTMLTextAreaElement>('.drawer-description')?.value;
        clearTimeout(timer.current);
        setLabel('Copying…');
        try {
            const markdown = Promise.all([getTaskForCopy(id), getSubtasks(id), getTaskEvents(id)])
                .then(([task, rows, events]) => taskMarkdown(draft === undefined ? task : {...task, description: draft}, rows, events));
            if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
                const content = markdown.then(text => new Blob([text], {type: 'text/plain'}));
                await navigator.clipboard.write([new ClipboardItem({'text/plain': content})]);
            } else {
                await navigator.clipboard.writeText(await markdown);
            }
            setLabel('Copied!');
            timer.current = setTimeout(() => { setLabel('Copy for AI'); onClose?.(); }, menu ? 700 : 1800);
        } catch {
            setLabel('Copy failed · Retry');
        }
    }

    return <button type="button" className={menu ? 'menu-item copy-task' : 'drawer-edit'}
        disabled={label === 'Copying…'} aria-live="polite" onClick={copy}>{label}</button>;
}
