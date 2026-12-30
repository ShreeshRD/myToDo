'use client'

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import useTaskManagement from '../hooks/useTaskManagement';
import { addTask, updateTaskFields, getSubtaskCounts } from "../service";
import { timerChanged } from "../lib/inProgressTimer";
import { useUI } from './UIContext';
import { calculatePredecessorUnfiltered } from '../lib/dragUtils';

const TaskContext = createContext();

export const useTasks = () => useContext(TaskContext);

export const TaskProvider = ({ children }) => {
    const taskManagement = useTaskManagement();
    const { darkMode, theme } = useUI();
    const [selectedProjects, setSelectedProjects] = useState([]);
    const [showPopup, setShowPopup] = useState(false);
    const [popupDate, setPopupDate] = useState("");
    const [popupTaskItem, setPopupTaskItem] = useState(null);
    const [detailTaskId, setDetailTaskId] = useState(null);
    const [subtaskCounts, setSubtaskCounts] = useState({});
    const [pushTaskItem, setPushTaskItem] = useState(null);

    // Checklist badges for every task row, refreshed whenever the task lists
    // reload so totals stay correct without a per-row request.
    const refreshSubtaskCounts = useCallback(async () => {
        try {
            const rows = await getSubtaskCounts();
            const next = {};
            (Array.isArray(rows) ? rows : []).forEach(({ taskId, total, done }) => {
                next[taskId] = { total, done };
            });
            setSubtaskCounts(next);
        } catch (err) {
            console.error('getSubtaskCounts backend failed:', err);
        }
    }, []);

    useEffect(() => {
        // Defer one tick: the fetch resolves later and must not set state during
        // the effect body (cascading-render guard).
        const timer = setTimeout(refreshSubtaskCounts, 0);
        return () => clearTimeout(timer);
    }, [refreshSubtaskCounts, taskManagement.taskDays, taskManagement.completedTasks, taskManagement.overdueTasks]);

    const toggleProject = (project) => {
        setSelectedProjects(prev => {
            if (prev.includes(project)) {
                return prev.filter(p => p !== project);
            } else {
                return [...prev, project];
            }
        });
    };

    const isTaskVisible = (task) => {
        if (!task.category || task.category === "None") return true;
        if (selectedProjects.length === 0) return true;
        return selectedProjects.includes(task.category);
    };

    const filteredTaskDays = Object.keys(taskManagement.taskDays).reduce((acc, date) => {
        const tasks = taskManagement.taskDays[date].filter(isTaskVisible).sort((a, b) => a.dayOrder - b.dayOrder);
        if (tasks.length > 0) {
            acc[date] = tasks;
        }
        return acc;
    }, {});

    const filteredCompletedTasks = Object.keys(taskManagement.completedTasks).reduce((acc, date) => {
        const tasks = taskManagement.completedTasks[date].filter(isTaskVisible);
        if (tasks.length > 0) {
            acc[date] = tasks;
        }
        return acc;
    }, {});

    // Unfiltered open tasks (project filters must not silence reminders)
    const allOpenTasks = [
        ...Object.values(taskManagement.taskDays).flat(),
        ...(taskManagement.overdueTasks.overdue || []),
    ].filter(task => !task.complete);

    const filteredOverdueTasks = {
        overdue: (taskManagement.overdueTasks.overdue || []).filter(isTaskVisible)
    };

    const callPopup = (date, task = null) => {
        setPopupDate(date);
        setPopupTaskItem(task);
        setShowPopup(true);
    };

    // Resolve the live task so the drawer reflects list edits and completion.
    const findTaskById = (id) => {
        if (id === null || id === undefined) return null;
        const targetId = id.toString();
        for (const date in taskManagement.taskDays) {
            const match = taskManagement.taskDays[date].find(t => t.id.toString() === targetId);
            if (match) return match;
        }
        for (const date in taskManagement.completedTasks) {
            const match = taskManagement.completedTasks[date].find(t => t.id.toString() === targetId);
            if (match) return match;
        }
        return (taskManagement.overdueTasks.overdue || []).find(t => t.id.toString() === targetId) || null;
    };

    const detailTask = findTaskById(detailTaskId);

    const openDetail = (task) => {
        if (task && task.id !== undefined && task.id !== null) {
            setDetailTaskId(task.id);
        }
    };

    const closeDetail = () => setDetailTaskId(null);

    // Push dialog: only open tasks can be pushed ("not in my hands").
    const openPush = (task) => {
        if (task && task.id !== undefined && task.id !== null && !task.complete) {
            setPushTaskItem(task);
        }
    };

    const closePush = () => setPushTaskItem(null);

    const handlePushed = async () => {
        timerChanged();
        setPushTaskItem(null);
        await taskManagement.fetchTasks();
        refreshSubtaskCounts();
    };

    // If the open detail task is deleted, findTaskById returns null and the
    // drawer hides itself; detailTaskId is cleared the next time a task is opened.

    const onPopupClose = async (taskID = -1, taskName = '', dateChoice, projectChoice = "None", priority = 0, repeatType = "NONE", repeatDuration = 0, taskOrder = 0, assignedTime = null, inProgress = false, timeTaken = 0, longTerm = false, goalId = null, estimatedMinutes = null, skillId = null, reminderMinutesBefore = null) => {
        // A reminder needs a time; the backend stores both
        const reminder = assignedTime ? reminderMinutesBefore : null;
        const isEditing = taskID !== -1 && taskID !== "-1" && taskID !== null && taskID !== undefined;

        if (taskName.trim() !== '') {
            if (isEditing) {
                // Update in place so the task keeps its ID. History, subtasks and
                // push chains all depend on a stable identity.
                try {
                    const result = await updateTaskFields(taskID, {
                        taskName,
                        taskDate: dateChoice,
                        category: projectChoice,
                        priority: String(priority),
                        repeatType,
                        repeatDuration: String(repeatDuration),
                        dayOrder: String(taskOrder),
                        assignedTime: assignedTime || "null",
                        reminderMinutesBefore: reminder == null ? "null" : String(reminder),
                        goalId: goalId == null ? "null" : String(goalId),
                        estimatedMinutes: estimatedMinutes == null ? "null" : String(estimatedMinutes),
                        skillId: skillId == null ? "null" : String(skillId),
                    });
                    if (result?.status?.startsWith('Error')) throw new Error(result.status);
                    await taskManagement.fetchTasks();
                } catch (err) {
                    console.error('updateTaskFields backend failed:', err);
                    window.alert('Could not save changes. Please try again.');
                    return false;
                }
            } else {
                let task;
                try {
                    task = await addTask(taskName, dateChoice, projectChoice, priority, repeatType, repeatDuration, longTerm, goalId, estimatedMinutes, skillId, assignedTime, reminder);
                } catch (err) {
                    console.error('addTask backend failed:', err);
                    window.alert('Could not create task. Please try again.');
                    return false;
                }

                if (inProgress) {
                    task.inProgress = true;
                    await taskManagement.updateBackend(task.id, "inProgress", true);
                    timerChanged();
                }

                if (timeTaken > 0) {
                    task.timeTaken = timeTaken;
                    await taskManagement.updateBackend(task.id, "timeTaken", timeTaken);
                }

                taskManagement.addToFrontend(task);
            }
        }
        setPopupDate("");
        setPopupTaskItem(null);
        setShowPopup(false);
    };

    // Delete all incomplete tasks with the given category
    const deleteTasksByCategory = async (category) => {
        // Get all incomplete tasks across taskDays and overdueTasks
        const tasksToDelete = [];

        // From taskDays (future/today tasks)
        for (const date in taskManagement.taskDays) {
            const tasks = taskManagement.taskDays[date];
            tasks.forEach(task => {
                if (task.category === category && !task.complete) {
                    tasksToDelete.push({ id: task.id, date });
                }
            });
        }

        // From overdueTasks
        (taskManagement.overdueTasks.overdue || []).forEach(task => {
            if (task.category === category && !task.complete) {
                tasksToDelete.push({ id: task.id, date: task.taskDate });
            }
        });

        // Delete each task
        for (const { id, date } of tasksToDelete) {
            await taskManagement.removeTask(id, date);
        }
    };

    // Clear category for all incomplete tasks with the given category (set to "None")
    const clearCategoryForTasks = async (category) => {
        // From taskDays (future/today tasks)
        for (const date in taskManagement.taskDays) {
            const tasks = taskManagement.taskDays[date];
            for (const task of tasks) {
                if (task.category === category && !task.complete) {
                    await taskManagement.updateTask(task.id, "category", "None", date);
                }
            }
        }

        // From overdueTasks
        for (const task of (taskManagement.overdueTasks.overdue || [])) {
            if (task.category === category && !task.complete) {
                await taskManagement.updateTask(task.id, "category", "None", task.taskDate);
            }
        }
    };

    const updateTaskWithDeletedProjectCheck = async (id, field, value, date) => {
        // Normal update (complete=true also clears inProgress inside updateTask).
        // Pass through failed so callers (e.g. Notes save) can retry.
        return taskManagement.updateTask(id, field, value, date);
    };

    const handleDragEnd = (result) => {
        const { destination, source, draggableId } = result;

        if (!destination) {
            return;
        }

        if (
            destination.droppableId === source.droppableId &&
            destination.index === source.index
        ) {
            return;
        }

        // Determine destination date
        let destDate;
        if (destination.droppableId === "tasks__list100") {
            // Dragging to overdue is not currently supported/handled for reordering
            return;
        } else {
            // Safer parsing for droppableId like "tasks__list10"
            const destIndex = parseInt(destination.droppableId.replace('tasks__list', ''), 10);
            destDate = taskManagement.startDate.add(destIndex, 'day').format('YYYY-MM-DD');
        }

        // Determine predecessor task ID
        // CRITICAL FIX: We need to map the filtered view's destination index to the unfiltered list
        // The drag-and-drop library gives us indexes based on the FILTERED view,
        // but moveTask operates on the UNFILTERED taskDays list.

        // Map to unfiltered list properly when filters are active
        const filteredDestTasks = filteredTaskDays[destDate] || [];
        const unfilteredDestTasks = taskManagement.taskDays[destDate] || [];

        // Use utility function to calculate predecessor
        const predecessorTaskId = calculatePredecessorUnfiltered(
            destination, source, filteredDestTasks, unfilteredDestTasks
        );

        taskManagement.moveTask(draggableId, destDate, predecessorTaskId);
    };

    return (
        <TaskContext.Provider value={{
            ...taskManagement,
            updateTask: updateTaskWithDeletedProjectCheck, // Override with edge case handling
            taskDays: filteredTaskDays,
            completedTasks: filteredCompletedTasks,
            overdueTasks: filteredOverdueTasks,
            allOpenTasks,
            showPopup,
            setShowPopup,
            popupDate,
            setPopupDate,
            popupTaskItem,
            setPopupTaskItem,
            callPopup,
            onPopupClose,
            detailTask,
            openDetail,
            closeDetail,
            pushTaskItem,
            openPush,
            closePush,
            handlePushed,
            subtaskCounts,
            refreshSubtaskCounts,
            darkMode,
            selectedProjects,
            setSelectedProjects,
            toggleProject,
            deleteTasksByCategory,
            clearCategoryForTasks,
            handleDragEnd // Override the one from taskManagement
        }}>
            {children}
            {taskManagement.practiceRequest && <dialog ref={(node) => { if (node && !node.open) node.showModal(); }} onCancel={() => taskManagement.practiceRequest.resolve(null)} className={`practice-completion confirm-card ${theme}`} aria-label="Log practice">
                <form onSubmit={(event) => {
                    event.preventDefault();
                    const data = new FormData(event.currentTarget);
                    taskManagement.practiceRequest.resolve({ practiceMinutes: data.get('minutes'), practiceRating: data.get('rating') });
                }}>
                    <h3 className="confirm-title">Log practice</h3>
                    <p className="confirm-message">{taskManagement.practiceRequest.name}</p>
                    <label>Duration (minutes) <input autoFocus name="minutes" type="number" min="1" step="1" required /></label>
                    <fieldset><legend>Rating</legend><div className="practice-ratings">
                        {[1, 2, 3, 4, 5].map(n => <label key={n}><input type="radio" name="rating" value={n} required /><span>{n}</span></label>)}
                    </div></fieldset>
                    <div className="confirm-actions">
                        <button className="confirm-cancel" type="button" onClick={() => taskManagement.practiceRequest.resolve(null)}>Cancel</button>
                        <button className="btn btn-primary" type="submit">Log and complete</button>
                    </div>
                </form>
            </dialog>}
        </TaskContext.Provider>
    );
};
