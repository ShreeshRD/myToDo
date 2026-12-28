// The date and capacity bar sit outside the library's droppable list.
export function upcomingHeaderTarget(columns, x, y, bounds) {
    for (const column of columns) {
        const rect = column.getBoundingClientRect();
        if (x < rect.left || x >= rect.right || y < rect.top || y >= rect.bottom) continue;
        const list = column.querySelector('.task_items');
        const first = list.querySelector('.drag-slot, [data-upcoming-row]');
        const limit = first ? bounds(first).top : list.getBoundingClientRect().top;
        if (y < limit) return {date: column.dataset.upcomingDate, zone: 'first'};
    }
    return null;
}

// Draggable handles and tasks share one flat index space for keyboard and pointer moves.
export function upcomingRows(tasks) {
    const groups = new Map();
    for (const t of tasks) {
        const key = t.upcomingGroup || t.id;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(t);
    }
    const rows = [];
    for (const members of groups.values()) {
        const anchor = members.find(t => !t.complete);
        const grouped = Boolean(anchor?.upcomingGroup);
        if (grouped) rows.push({ id: 'group-' + anchor.upcomingGroup, task: anchor, handle: true });
        members.forEach((task,i) => rows.push({
            id: String(task.id), task, grouped, last: grouped && i === members.length - 1
        }));
    }
    return rows;
}

export function upcomingMove(result, columns) {
    const {source, combine, destination, draggableId} = result;
    const drop = combine || destination;
    if (!drop || result.reason === 'CANCEL') return;
    const row = columns[source.droppableId][source.index];
    if (!row || row.id !== draggableId) return;
    const {task, handle} = row;
    const rows = columns[drop.droppableId].filter(r => r.id !== draggableId);
    const other = combine && rows.find(r => r.id === combine.draggableId)?.task;
    if (combine && (!other || other.complete || task.complete || other.id === task.id)) return;
    if (drop.droppableId === 'Overdue' && other && other.taskDate !== task.taskDate) return;
    const date = drop.droppableId === 'Overdue' ? (other?.taskDate || task.taskDate) : drop.droppableId;
    if (drop.droppableId === 'Overdue' && source.droppableId !== 'Overdue') return;
    if (!combine && drop.droppableId === source.droppableId && drop.index === source.index &&
        (handle || !task.upcomingGroup)) return;
    // A grip moves its own box, even when dropped directly on another task.
    const join = other && !handle;
    const insertion = other ? rows.findIndex(r => r.task === other) : drop.index;
    const next = rows.slice(insertion).find(r =>
        (!handle || r.task.upcomingGroup !== task.upcomingGroup) && r.task.id !== task.id && r.task.taskDate === date);
    return {id:task.id, from:task.taskDate, date, group:task.upcomingGroup || null,
        ...(handle ? {members: columns[source.droppableId].filter(r => !r.handle && !r.task.complete &&
            r.task.upcomingGroup === task.upcomingGroup && r.task.taskDate === task.taskDate).map(r => r.task.id)} : {}),
        whole:Boolean(handle), reorder:Boolean(destination?.reorder || (result.mode === 'SNAP' && destination &&
            !handle && task.upcomingGroup && source.droppableId === destination.droppableId &&
            rows[destination.index - 1]?.task.upcomingGroup === task.upcomingGroup)), join:join ? other.id : null, before:join ? null : next?.task.id ?? null};
}
