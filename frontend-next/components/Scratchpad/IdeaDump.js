import React, { useState } from 'react';
import { suggestIdeas } from '../../service';
import { proposals } from './ideas';

const text = block => [block.content, ...(block.children || []).map(text)].join('\n').trim();

export default function IdeaDump({ blocks, projects, status, approve }) {
    const [review, setReview] = useState(null);
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const categories = [...new Set([...projects, 'Miscellaneous'])];
    const ideas = blocks.filter(b => text(b));
    const rows = review?.source === blocks ? review.rows : [];
    const ready = !busy && status === 'Saved';
    const chosen = rows.filter(r => r.selected);
    const topics = [...new Set(rows.map(r => r.topic).filter(Boolean))];
    const update = (id, patch) => setReview({ ...review, rows: rows.map(r => r.id === id ? {...r,...patch} : r) });

    async function processIdeas() {
        setBusy(true);
        setMessage('Checking local model…');
        const lines = ideas.map(text);
        let model;
        try {
            const result = await suggestIdeas(categories, lines);
            if (!Array.isArray(result.items) || result.items.length !== lines.length ||
                result.items.some(item => typeof item?.task !== 'boolean')) throw Error();
            model = result.items;
            setMessage('Local AI suggestions');
        } catch {
            setMessage('Local AI unavailable. Using offline keyword suggestions.');
        }
        const today = new Date();
        today.setMinutes(today.getMinutes() - today.getTimezoneOffset());
        const suggestions = proposals(lines, categories, model);
        setReview({ source: blocks, rows: suggestions.map((s,i) => ({
            ...s, id: ideas[i].id, line: lines[i], selected: false, date: today.toISOString().slice(0,10),
            category: !s.task && s.topic ? s.topic : s.category
        })) });
        setBusy(false);
    }

    async function apply() {
        setBusy(true);
        try {
            await approve(chosen.map(({id, category, task, date}) => ({id, category, task, date: task ? date : null})));
            setReview(null);
            setMessage('Moved ' + chosen.length + ' approved idea(s).');
        } catch {
            setMessage('Could not confirm the move. Reload before retrying.');
        } finally { setBusy(false); }
    }

    return <section className="idea-panel" aria-label="Idea review">
        <div className="idea-actions">
            <button disabled={!ready || !ideas.length} onClick={processIdeas}>Process Ideas</button>
            <span role="status">{review && review.source !== blocks && !busy ? 'Ideas changed. Process again.' :
                message || 'Write one idea per block. Nested notes stay together.'}</span>
        </div>
        {!!rows.length && <>
            {topics.map(topic => <p key={topic}>Suggested topic · <strong>{topic}</strong> · {rows.filter(r => r.topic === topic).length} ideas</p>)}
            {rows.map(row => <div className="idea-row" key={row.id}>
                <label><input type="checkbox" checked={row.selected} onChange={e => update(row.id,{selected:e.target.checked})} />
                    <span>{row.line}{row.topic && <small>Topic · {row.topic}</small>}</span></label>
                <select aria-label="Destination" value={row.task ? 'task' : 'page'} onChange={e => update(row.id,{
                    task:e.target.value === 'task', category: categories.includes(row.category) ? row.category : 'Miscellaneous'
                })}><option value="page">Subpage</option><option value="task">Task</option></select>
                <select aria-label="Category" value={row.category} onChange={e => update(row.id,{category:e.target.value})}>
                    {[...new Set(row.task ? categories : [...categories,...topics])].map(c => <option key={c}>{c}</option>)}
                </select>
                {row.task && <input aria-label="Task date" type="date" value={row.date} onChange={e => update(row.id,{date:e.target.value})} />}
            </div>)}
            <div className="idea-actions"><button disabled={!ready || !chosen.length || chosen.some(r=>r.task && !r.date)} onClick={apply}>
                Approve selected ({chosen.length})</button>
                <button disabled={busy} onClick={() => {setReview(null);setMessage('');}}>Cancel</button>
            </div>
        </>}
    </section>;
}
