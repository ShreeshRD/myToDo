'use client'

import React, { useState, useEffect } from 'react';
import { DragDropContext, Droppable, Draggable } from "@hello-pangea/dnd";
import dayjs from 'dayjs';
import DeleteIcon from '@mui/icons-material/DeleteOutline';
import { IoNotificationsOutline, IoTimeOutline } from "react-icons/io5";
import { projectColor } from "../lib/projectColors";
import DoneTasks from "./DoneTasks";
import CustomCheckbox from "./CustomCheckbox";
import CustomContextMenu from "./CustomContextMenu";
import DayCapacityBar from "./DayCapacityBar";
import { useTasks } from "../contexts/TaskContext";
import { useUI } from "../contexts/UIContext";
import { useStopwatch } from "../contexts/StopwatchContext";
import { getGoals } from "../service";
import { goalProgressLabel } from "./GoalsView";
import { formatTimeTaken } from "../lib/dateHelpers";
import '../styles/todoitem.css';
import '../styles/todayview.scss';
import '../styles/GoalsView.scss';

// Generate time slots every 90 minutes from 00:00 to 00:00 (next day)
const generateTimeSlots = () => {
    const slots = [];
    // Use startOf('day') to ensure milliseconds are 0
    let currentTime = dayjs().startOf('day');
    // End at midnight (start of next day)
    const endTime = dayjs().add(1, 'day').startOf('day');

    while (currentTime.isBefore(endTime)) {
        slots.push(currentTime.format('HH:mm'));
        currentTime = currentTime.add(90, 'minute');
    }
    return slots;
};

const TIME_SLOTS = generateTimeSlots();

function TodayView() {
    const { taskDays, updateTask, removeTask, callPopup, openDetail, openPush, subtaskCounts } = useTasks();
    const { theme, openGoal } = useUI();
    const { active, elapsed } = useStopwatch();
    const [todayTasks, setTodayTasks] = useState([]);
    const [assignedTasks, setAssignedTasks] = useState({});
    const [overdueTasks, setOverdueTasks] = useState([]);
    const [currentTime, setCurrentTime] = useState(dayjs());
    const [contextMenu, setContextMenu] = useState({ visible: false, x: 0, y: 0, task: null });
    const [warnTask, setWarnTask] = useState(null);
    const [goals, setGoals] = useState([]);
    const warnTimer = React.useRef(null);
    const goalsCancelledRef = React.useRef(false);
    const goalsRequestRef = React.useRef(0);

    useEffect(() => () => clearTimeout(warnTimer.current), []);

    const loadGoals = React.useCallback(async () => {
        const requestId = ++goalsRequestRef.current;
        try {
            const rows = await getGoals();
            if (!goalsCancelledRef.current && requestId === goalsRequestRef.current) {
                setGoals(Array.isArray(rows) ? rows : []);
            }
        } catch (err) {
            console.error('getGoals failed:', err);
        }
    }, []);

    useEffect(() => {
        goalsCancelledRef.current = false;
        const timer = setTimeout(loadGoals, 0);
        return () => {
            goalsCancelledRef.current = true;
            clearTimeout(timer);
        };
    }, [loadGoals]);

    // Slim strip: only goals with at least one task scheduled today.
    const todayGoalStrip = (() => {
        const today = dayjs().format('YYYY-MM-DD');
        const scheduledToday = taskDays[today] || [];
        if (scheduledToday.length === 0) return [];
        const byGoal = new Map();
        scheduledToday.forEach((task) => {
            if (task.goalId == null) return;
            const key = String(task.goalId);
            byGoal.set(key, (byGoal.get(key) || 0) + 1);
        });
        if (byGoal.size === 0) return [];
        return goals
            .filter((g) => g.kind !== 'SKILL' && g.status === 'ACTIVE' && byGoal.has(String(g.id)))
            .map((g) => ({
                goal: g,
                taskCount: byGoal.get(String(g.id)),
            }));
    })();

    const scheduled = taskDays[dayjs().format('YYYY-MM-DD')] || [];
    const done = scheduled.filter(task => task.complete);

    // Every task scheduled today for the capacity bar: unassigned + all time
    // slots, deduped by id. Overdue tasks are not included (see render site).
    const todayBarTasks = (() => {
        const seen = new Set();
        const list = [];
        [...done, ...todayTasks, ...Object.values(assignedTasks).flat()].forEach((task) => {
            const key = String(task.id);
            if (seen.has(key)) return;
            seen.add(key);
            list.push(task);
        });
        return list;
    })();

    // Inline row notice (open checklist items, kept deferred copy, …).
    const showRowWarning = (taskId, message) => {
        setWarnTask({ id: taskId, message });
        clearTimeout(warnTimer.current);
        warnTimer.current = setTimeout(() => setWarnTask(null), 4000);
    };

    // Update current time every minute
    useEffect(() => {
        const timer = setInterval(() => {
            setCurrentTime(dayjs());
        }, 60000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        const today = dayjs().format('YYYY-MM-DD');
        const tasks = taskDays[today] || [];

        const unassigned = [];
        const assigned = {};
        const overdue = [];

        // Initialize assigned slots
        TIME_SLOTS.forEach(slot => {
            assigned[slot] = [];
        });

        // Sort tasks by dayOrder
        const sortedTasks = [...tasks].sort((a, b) => a.dayOrder - b.dayOrder);

        sortedTasks.forEach(task => {
            if (task.complete) return;
            if (task.assignedTime && task.assignedTime !== "null") {
                const timeStr = task.assignedTime.substring(0, 5); // HH:mm

                // Check if task is incomplete and its timeslot has ended
                // A timeslot is 90 minutes long, so we need to check if the END of the slot has passed
                // Only move to overdue if the entire timeslot (start time + 90 minutes) is in the past

                const taskTime = dayjs(`${today}T${task.assignedTime}`);
                const taskSlotEndTime = taskTime.add(90, 'minute');

                if (taskSlotEndTime.isBefore(currentTime)) {
                    overdue.push(task);
                } else {
                    if (assigned[timeStr]) {
                        assigned[timeStr].push(task);
                    } else {
                        // Fallback logic
                        let foundSlot = false;
                        for (let i = TIME_SLOTS.length - 1; i >= 0; i--) {
                            const slotTime = dayjs(`${today}T${TIME_SLOTS[i]}`);
                            // If task time matches slot or is after slot (but before next slot)
                            if (taskTime.isSame(slotTime) || taskTime.isAfter(slotTime)) {
                                if (assigned[TIME_SLOTS[i]]) {
                                    assigned[TIME_SLOTS[i]].push(task);
                                    foundSlot = true;
                                    break;
                                }
                            }
                        }
                        if (!foundSlot) {
                            unassigned.push(task);
                        }
                    }
                }
            } else {
                unassigned.push(task);
            }
        });

        setTodayTasks(unassigned);
        setAssignedTasks(assigned);
        setOverdueTasks(overdue);
    }, [taskDays, currentTime]); // Re-run when currentTime changes to move tasks to overdue

    // Scroll to current time when assignedTasks are ready
    const hasScrolledRef = React.useRef(false);
    // ADJUST THIS VALUE: Positive value moves the line DOWN from the top
    const SCROLL_OFFSET_PX = 30;

    useEffect(() => {
        // Only scroll if we haven't scrolled yet and tasks are populated (keys exist)
        if (!hasScrolledRef.current && Object.keys(assignedTasks).length > 0) {
            // Small timeout to ensure DOM is ready after state update
            const timer = setTimeout(() => {
                const timeLineElement = document.querySelector('.current-time-line');
                const scrollContainer = document.querySelector('.schedule-column');

                if (timeLineElement && scrollContainer) {
                    // Calculate position relative to container
                    const lineRect = timeLineElement.getBoundingClientRect();
                    const containerRect = scrollContainer.getBoundingClientRect();
                    const relativeTop = lineRect.top - containerRect.top;

                    // Scroll so the line is SCROLL_OFFSET_PX from the top
                    scrollContainer.scrollTo({
                        top: scrollContainer.scrollTop + relativeTop - SCROLL_OFFSET_PX,
                        behavior: 'smooth'
                    });

                    hasScrolledRef.current = true;
                }
            }, 100);
            return () => clearTimeout(timer);
        }
    }, [assignedTasks]);

    const onDragEnd = (result) => {
        const { source, destination, draggableId } = result;

        if (!destination) return;

        if (
            source.droppableId === destination.droppableId &&
            source.index === destination.index
        ) {
            return;
        }

        const taskId = draggableId;
        const today = dayjs().format('YYYY-MM-DD');

        // 1. Optimistic Update
        const newTodayTasks = [...todayTasks];
        const newAssignedTasks = { ...assignedTasks };
        const newOverdueTasks = [...overdueTasks];

        let sourceList, destList;

        // Identify source list
        if (source.droppableId === 'unassigned') {
            sourceList = newTodayTasks;
        } else if (source.droppableId === 'overdue') {
            sourceList = newOverdueTasks;
        } else {
            sourceList = newAssignedTasks[source.droppableId];
        }

        // Identify destination list
        if (destination.droppableId === 'unassigned') {
            destList = source.droppableId === 'unassigned' ? newTodayTasks : newTodayTasks;
        } else if (destination.droppableId === 'overdue') {
            destList = source.droppableId === 'overdue' ? newOverdueTasks : newOverdueTasks;
        } else {
            if (source.droppableId === destination.droppableId) {
                destList = sourceList;
            } else {
                destList = newAssignedTasks[destination.droppableId];
            }
        }

        // Remove from source
        const [movedTask] = sourceList.splice(source.index, 1);

        // Update task properties
        if (destination.droppableId !== 'unassigned' && destination.droppableId !== 'overdue') {
            movedTask.assignedTime = destination.droppableId + ":00";
        } else {
            movedTask.assignedTime = null;
        }

        // Add to destination
        destList.splice(destination.index, 0, movedTask);

        setTodayTasks(newTodayTasks);
        setAssignedTasks(newAssignedTasks);
        setOverdueTasks(newOverdueTasks);

        // 2. Persist Changes
        updateTask(parseInt(taskId), "assignedTime", movedTask.assignedTime ? movedTask.assignedTime : "null", today);

        // 3. Persist Order
        let currentOrder = 1;

        // Overdue tasks first? Or Unassigned? Usually Overdue is top priority.
        newOverdueTasks.forEach(task => {
            if (task.dayOrder !== currentOrder) {
                updateTask(task.id, "dayOrder", currentOrder, today);
                task.dayOrder = currentOrder;
            }
            currentOrder++;
        });

        newTodayTasks.forEach(task => {
            if (task.dayOrder !== currentOrder) {
                updateTask(task.id, "dayOrder", currentOrder, today);
                task.dayOrder = currentOrder;
            }
            currentOrder++;
        });

        TIME_SLOTS.forEach(slot => {
            if (newAssignedTasks[slot]) {
                newAssignedTasks[slot].forEach(task => {
                    if (task.dayOrder !== currentOrder) {
                        updateTask(task.id, "dayOrder", currentOrder, today);
                        task.dayOrder = currentOrder;
                    }
                    currentOrder++;
                });
            }
        });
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
            callPopup(dayjs().format('YYYY-MM-DD'), contextMenu.task);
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
        if (task.inProgress && !task.complete) className += ' in-progress';
        if (task.longTerm) className += ' long-term';
        return className;
    };

    const taskCard = (task, provided = {}) => (
                <div key={task.id}
                    className={getTaskClassName(task)}
                    {...provided.draggableProps}
                    {...provided.dragHandleProps}
                    ref={provided.innerRef}
                    onClick={() => openDetail(task)}
                    onContextMenu={(e) => !task.complete && handleContextMenu(e, task)}
                    style={{ ...provided.draggableProps?.style, marginBottom: '8px' }}
                >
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
                                // Goal strip progress depends on linked-task completions.
                                if (task.goalId != null) {
                                    loadGoals();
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
                        {task.assignedTime && task.assignedTime !== "null" && !task.complete && (
                            <span className="task_meta">
                                {task.reminderMinutesBefore != null
                                    ? <IoNotificationsOutline className="task_meta_icon" title="Reminder set" />
                                    : <IoTimeOutline className="task_meta_icon" />}
                                {dayjs(`2000-01-01T${task.assignedTime}`).format('h:mm A')}
                            </span>
                        )}
                        {subtaskCounts[task.id] && subtaskCounts[task.id].total > 0 && (
                            <span className="task_meta">{subtaskCounts[task.id].done}/{subtaskCounts[task.id].total} subtasks</span>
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
                </div>
    );

    const renderTask = (task, index) => (
        <Draggable isDragDisabled={!!task.boardId} key={task.id} draggableId={task.id.toString()} index={index}>
            {provided => taskCard(task, provided)}
        </Draggable>
    );

    // Helper to determine if a slot is in the past
    const isSlotInPast = (slot) => {
        const today = dayjs().format('YYYY-MM-DD');
        const slotTime = dayjs(`${today}T${slot}`);
        // Slot is 90 mins. If current time is past the END of the slot? 
        // Or if current time is past the START?
        // "Sections before it should be covered by a dark window"
        // Usually means fully past slots.
        // If current time is 10:00. 09:00 slot (ends 10:30) is current.
        // 07:30 slot (ends 09:00) is past.
        const slotEndTime = slotTime.add(90, 'minute');
        return currentTime.isAfter(slotEndTime);
    };

    // Helper to calculate current time line position
    const getCurrentTimeLineStyle = (slot) => {
        const today = dayjs().format('YYYY-MM-DD');
        const slotTime = dayjs(`${today}T${slot}`);
        const slotEndTime = slotTime.add(90, 'minute');

        if (currentTime.isAfter(slotTime) && currentTime.isBefore(slotEndTime)) {
            // Calculate percentage
            const diff = currentTime.diff(slotTime, 'minute');
            const percentage = (diff / 90) * 100;
            return { top: `${percentage}%` };
        }
        return null;
    };

    return (
        <div className={`today-view ${theme}`}>
            {todayGoalStrip.length > 0 && (
                <div className="today-goal-strip" aria-label="Goals with work today">
                    {todayGoalStrip.map(({ goal, taskCount }) => (
                        <button
                            key={goal.id}
                            type="button"
                            className="goal-strip-chip"
                            onClick={() => openGoal(goal.id)}
                            title={`Open ${goal.title}`}
                        >
                            <span className="goal-strip-name">{goal.title}</span>
                            <span className="goal-strip-progress">{goalProgressLabel(goal)}</span>
                            <span className="goal-strip-count">
                                {taskCount} task{taskCount === 1 ? '' : 's'}
                            </span>
                        </button>
                    ))}
                </div>
            )}
            {/* Day budget header: every task scheduled today (unassigned +
                time slots), deduped by id. Overdue is deliberately excluded —
                it lives outside the 3h budget. */}
            <DayCapacityBar tasks={todayBarTasks} />
            <div className="today-main">
                <DragDropContext onDragEnd={onDragEnd}>
                    {/* Tasks Column */}
                    <div className="tasks-column">

                        {/* Overdue Section */}
                        {overdueTasks.length > 0 && (
                            <div className="overdue-section">
                                <h3>Overdue <span className="today-count">{overdueTasks.length}</span></h3>
                                <Droppable droppableId="overdue">
                                    {(provided) => (
                                        <div
                                            ref={provided.innerRef}
                                            {...provided.droppableProps}
                                            className="overdue-list"
                                        >
                                            {overdueTasks.map((task, index) => renderTask(task, index))}
                                            {provided.placeholder}
                                        </div>
                                    )}
                                </Droppable>
                            </div>
                        )}

                        {/* Unassigned Tasks */}
                        <div className="unassigned-section">
                            <h3>Tasks {todayTasks.length > 0 && <span className="today-count">{todayTasks.length}</span>}</h3>
                            <Droppable droppableId="unassigned">
                                {(provided) => (
                                    <div
                                        ref={provided.innerRef}
                                        {...provided.droppableProps}
                                        className="unassigned-list"
                                    >
                                        {todayTasks.map((task, index) => renderTask(task, index))}
                                        {provided.placeholder}
                                    </div>
                                )}
                            </Droppable>
                            <DoneTasks tasks={done} total={scheduled.length}>
                                {task => taskCard(task)}
                            </DoneTasks>
                        </div>
                    </div>

                    {/* Schedule Column */}
                    <div className="schedule-column">
                        <h3>Schedule</h3>
                        <div className="slots-container">
                            {TIME_SLOTS.map((slot) => {
                                const isPast = isSlotInPast(slot);
                                const lineStyle = getCurrentTimeLineStyle(slot);
                                const hasTasks = assignedTasks[slot] && assignedTasks[slot].length > 0;

                                // Hide past slots if they have no tasks
                                if (isPast && !hasTasks) {
                                    return null;
                                }

                                return (
                                    <div key={slot} className="time-slot">
                                        <div className="slot-label">
                                            {slot}
                                        </div>
                                        <Droppable droppableId={slot}>
                                            {(provided, snapshot) => (
                                                <div
                                                    ref={provided.innerRef}
                                                    {...provided.droppableProps}
                                                    className={`slot-droppable${snapshot.isDraggingOver ? ' dragging-over' : ''}${isPast ? ' past' : ''}`}
                                                >
                                                    {/* Current-time line */}
                                                    {lineStyle && (
                                                        <div className="current-time-line" style={{ top: lineStyle.top }} />
                                                    )}

                                                    {/* Content */}
                                                    <div className="slot-content">
                                                        {assignedTasks[slot] && assignedTasks[slot].map((task, index) => renderTask(task, index))}
                                                    </div>
                                                    {provided.placeholder}
                                                </div>
                                            )}
                                        </Droppable>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </DragDropContext>
            </div>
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
        </div>
    );
}

export default TodayView;
