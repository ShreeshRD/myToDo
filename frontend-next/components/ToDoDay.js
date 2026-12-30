'use client'

import React from "react";
import { Droppable, Draggable } from "@hello-pangea/dnd";
import { BsArrowRepeat } from "react-icons/bs";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { IoNotificationsOutline, IoTimeOutline } from "react-icons/io5";
import DoneTasks from "./DoneTasks";
import CustomCheckbox from "./CustomCheckbox";
import CustomContextMenu from "./CustomContextMenu";
import DayCapacityBar from "./DayCapacityBar";
import '../styles/todoitem.css';
import { useTasks } from "../contexts/TaskContext";
import { useStopwatch } from "../contexts/StopwatchContext";
import { useUI } from "../contexts/UIContext";
import { formatTaskDate, formatDateShort, formatTimeTaken } from "../lib/dateHelpers";
import { projectColor } from "../lib/projectColors";
import dayjs from "dayjs";

import { MdClose, MdDragIndicator } from 'react-icons/md';

function ToDoDay({ tasks, done = [], overdueCount = 0, date, id, rows, saving, past, preview, fluid, dissolve }) {
    const { updateTask, removeTask, callPopup, openDetail, openPush, subtaskCounts } = useTasks();
    const { theme } = useUI();
    const { active, elapsed } = useStopwatch();
    const title = formatTaskDate(date);
    const [contextMenu, setContextMenu] = React.useState({ visible: false, x: 0, y: 0, task: null });
    const [warnTask, setWarnTask] = React.useState(null);
    const warnTimer = React.useRef(null);

    React.useEffect(() => () => clearTimeout(warnTimer.current), []);

    // Inline row notice (open checklist items, kept deferred copy, …).
    const showRowWarning = (taskId, message) => {
        setWarnTask({ id: taskId, message });
        clearTimeout(warnTimer.current);
        warnTimer.current = setTimeout(() => setWarnTask(null), 4000);
    };

    const handleContextMenu = (e, task) => {
        e.preventDefault();
        setContextMenu({
            visible: true,
            x: e.clientX,
            y: e.clientY,
            task: task
        });
    };

    const handleCloseContextMenu = () => {
        setContextMenu({ ...contextMenu, visible: false });
    };

    const handleMarkInProgress = () => {
        if (contextMenu.task) {
            updateTask(contextMenu.task.id, "inProgress", !contextMenu.task.inProgress, contextMenu.task.taskDate);
        }
        handleCloseContextMenu();
    };

    const handleToggleLongTerm = () => {
        if (contextMenu.task) {
            updateTask(contextMenu.task.id, "longTerm", !contextMenu.task.longTerm, contextMenu.task.taskDate);
        }
        handleCloseContextMenu();
    };

    const handleEdit = () => {
        if (contextMenu.task) {
            callPopup(date, contextMenu.task);
        }
        handleCloseContextMenu();
    };

    const handlePush = () => {
        if (contextMenu.task) {
            openPush(contextMenu.task);
        }
        handleCloseContextMenu();
    };

    // Right-clicking the checkbox pushes directly, without the context menu.
    const handlePushFromCheckbox = (e, task) => {
        e.preventDefault();
        e.stopPropagation();
        openPush(task);
    };

    const getTaskClassName = (task) => {
        let className = `todo_item_box ${theme}`;
        if (id === 100) className += ' overdue';
        if (task.inProgress && !task.complete) className += ' in-progress';
        if (task.longTerm) className += ' long-term';
        return className;
    };

    const taskBody = task => (<>
            <div className="todo_item_inner">
                <CustomCheckbox disabled={!!task.boardId}
                    checked={task.complete}
                    onContextMenu={(e) => !task.complete && handlePushFromCheckbox(e, task)}
                    onChange={async (e) => {
                        e.stopPropagation();
                        const newComplete = !task.complete;
                        if (newComplete) {
                            const counts = subtaskCounts[task.id];
                            if (counts && counts.total > counts.done) {
                                showRowWarning(task.id, 'Completed with open checklist items');
                            }
                        }
                        const result = await updateTask(task.id, "complete", newComplete, task.taskDate);
                        if (result?.warning) {
                            showRowWarning(task.id, result.warning);
                        }
                    }}
                    priority={task.priority ?? 0}
                />
                <div className="task_label">
                    <span className={task.complete ? 'completed-title' : ''}>
                        {task.name}
                    </span>
                </div>
                {!task.boardId && <button
                    className="todo_delete"
                    title="Move to Recycle Bin"
                    aria-label={`Move ${task.name} to Recycle Bin`}
                    onClick={async (e) => {
                        e.stopPropagation();
                        if (!await removeTask(task.id))
                            window.alert('Could not move task to the Recycle Bin. Please try again.');
                    }}
                >
                    <DeleteIcon className="todo_delete_icon" />
                </button>}
            </div>
            <div className="task_infobar">
                {date === "Overdue" && (
                    <span className="task_meta task_meta--overdue">{formatDateShort(task.taskDate)}</span>
                )}
                {task.assignedTime && task.assignedTime !== "null" && !task.complete && (
                    <span className="task_meta">
                        {task.reminderMinutesBefore != null
                            ? <IoNotificationsOutline className="task_meta_icon" title="Reminder set" />
                            : <IoTimeOutline className="task_meta_icon" />}
                        {dayjs(`2000-01-01T${task.assignedTime}`).format('h:mm A')}
                    </span>
                )}
                {task.repeatType && task.repeatType !== "NONE" && (
                    <span className="task_meta"><BsArrowRepeat className="repeat_icon" /></span>
                )}
                {subtaskCounts[task.id] && subtaskCounts[task.id].total > 0 && (
                    <span className="task_meta">{subtaskCounts[task.id].done}/{subtaskCounts[task.id].total}</span>
                )}
                {task.complete && (task.timeTaken > 0 || active?.summaryId === task.id) && (
                    <span className="task_meta">{formatTimeTaken((task.timeTaken || 0) + (active?.summaryId === task.id ? elapsed : 0))}</span>
                )}
                {task.pushCount > 0 && (
                    <span className="push-badge">Pushed {task.pushCount}×</span>
                )}
                {task.category && task.category !== 'None' && (
                    <span className="task_meta task_meta--project">
                        <span className="task_project_hash" style={{ color: projectColor(task.category) }}>#</span>
                        {task.category}
                    </span>
                )}
            </div>
            {warnTask && warnTask.id === task.id && (
                <div className="subtask-warning">
                    {warnTask.message}
                </div>
            )}
    </>);

    return (
        <div className="tasks" data-upcoming-date={past || date === 'Overdue' ? undefined : date}>
            <div className={`todo_items_title${id === 100 ? ' overdue' : ''}`}>
                <b suppressHydrationWarning>{title}</b>
                {tasks.length > 0 && <span className="todo_items_count">{tasks.filter(t => !t.complete).length || ''}</span>}
            </div>
            {/* Overdue is not a dated day — it stays out of the 3h budget. */}
            {id !== 100 && <DayCapacityBar tasks={[...tasks, ...done]} />}
            <Droppable droppableId={date} isCombineEnabled isDropDisabled={past}>
                {(provided) => (
                    <div
                        className={fluid ? 'task_items pointer-drag' : 'task_items'}
                        data-drop-first={preview?.date === date && preview.zone === 'first' && !preview.slide || undefined}
                        {...provided.droppableProps}
                        ref={provided.innerRef}
                    >
                        {rows.map(({ task, id: dragId, handle, grouped, last }, index) => (
                            <Draggable key={dragId} draggableId={dragId} index={index} isDragDisabled={saving || past || !!task.boardId}>
                                {(provided, snapshot) => {
                                const lifted = fluid && snapshot.isDragging;
                                const slide = preview?.date === date && preview.slide;
                                const shift = slide?.offsets?.[dragId];
                                const landingLast = slide && rows[slide.to]?.last;
                                const visualEnd = slide && preview.same && shift
                                    ? rows[index + Math.sign(shift)]?.last : last;
                                const dragStyle = provided.draggableProps.style;
                                const style = lifted && snapshot.isDropAnimating
                                    ? {...dragStyle, transitionDuration:'0.001s'}
                                    : shift ? {...dragStyle, '--slide-y': shift + 'px'} : dragStyle;
                                const members = lifted && handle
                                    ? tasks.filter(t => !t.complete && t.upcomingGroup === task.upcomingGroup) : [];
                                return <>
                                {lifted && <div aria-hidden className={handle ? 'bundle-grip drag-slot' :
                                    getTaskClassName(task) + ' drag-slot' + (grouped ? ' bundled' : '') + (last ? ' bundle-end' : '') + (slide ? (landingLast ? ' preview-end' : ' preview-middle') : '')}
                                    data-landing={slide ? 'true' : undefined}
                                    style={{height: dragStyle.height, '--slide-y': (slide?.distance || 0) + 'px'}} />}
                                {handle ? (
                                    <div data-group={task.upcomingGroup} data-upcoming-row={dragId} data-column={date} data-zone={!slide && preview?.id === dragId ? preview.zone : undefined} ref={provided.innerRef} {...provided.draggableProps} style={style}
                                        className={'bundle-grip ' + theme + (lifted ? ' moving-box' : '') + (!fluid && snapshot.combineTargetFor ? ' join-target' : '')}
                                    >
                                        <span className="bundle-handle" {...provided.dragHandleProps}
                                            aria-label="Drag group to another day" title="Drag to move open tasks together">
                                            <MdDragIndicator aria-hidden />
                                        </span>
                                        {!lifted && <button type="button" className="bundle-remove" disabled={saving || fluid}
                                            aria-label="Ungroup tasks" title="Ungroup tasks" onClick={() => dissolve(task)}>
                                            <MdClose aria-hidden />
                                        </button>}
                                        {lifted && <div className="moving-members" aria-hidden inert={true}>
                                            {members.map((member,i) => <div key={member.id}
                                                className={getTaskClassName(member) + ' bundled' + (i === members.length-1 ? ' bundle-end' : '')}>
                                                {taskBody(member)}
                                            </div>)}
                                        </div>}
                                    </div>
                                ) : (
                                    <div
                                        className={getTaskClassName(task) + (lifted ? ' moving-card' : '') + (grouped ? ' bundled' : '') +
                                            (last ? ' bundle-end' : '') + (shift && preview.same ? (visualEnd ? ' preview-end' : ' preview-middle') : '') + (!fluid && snapshot.combineTargetFor && !task.complete ? ' join-target' : '')}
                                        data-task-id={task.id} data-group={task.upcomingGroup} data-upcoming-row={dragId} data-column={date}
                                        data-zone={!slide && preview?.id === dragId ? preview.zone : undefined}
                                        {...provided.draggableProps} style={style}
                                        {...provided.dragHandleProps}
                                        ref={provided.innerRef}
                                        onClick={() => openDetail(task)}
                                        onContextMenu={(e) => handleContextMenu(e, task)}
                                    >
                                        {taskBody(task)}
                                    </div>
                                )}
                                </>;
                                }}
                            </Draggable>
                        ))}
                        <DoneTasks tasks={done} total={tasks.length + done.length + overdueCount}>
                            {task => (
                                <div key={task.id} className={getTaskClassName(task)} onClick={() => openDetail(task)}
                                    onContextMenu={e => handleContextMenu(e, task)}>
                                    {taskBody(task)}
                                </div>
                            )}
                        </DoneTasks>
                        {date !== "Overdue" ? (
                            <div className="footer_div">
                                <button className={`tasks_footer ${theme}`} onClick={() => callPopup(date)}>
                                    <span className="tasks_footer_icon"><AddIcon className="add-icon" /></span>
                                    Add task
                                </button>
                            </div>
                        ) : null}
                        {provided.placeholder}
                    </div>
                )}
            </Droppable>
            <CustomContextMenu
                visible={contextMenu.visible}
                x={contextMenu.x}
                y={contextMenu.y}
                task={contextMenu.task}
                onClose={handleCloseContextMenu}
                onMarkInProgress={handleMarkInProgress}
                onToggleLongTerm={handleToggleLongTerm}
                onEdit={handleEdit}
                onPush={handlePush}
            />
        </div >
    );
}

export default ToDoDay;
