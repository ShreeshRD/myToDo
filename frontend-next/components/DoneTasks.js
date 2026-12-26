import React from 'react';

export default function DoneTasks({ tasks, total, children }) {
    if (!tasks.length) return null;
    return (
        <details className="done-tasks">
            <summary>Done <span>{tasks.length}/{total}</span></summary>
            {tasks.map(children)}
        </details>
    );
}
