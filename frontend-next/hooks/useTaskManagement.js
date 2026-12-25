import { useState, useEffect, useCallback } from 'react';
import dayjs from 'dayjs';
import { getTasks, updateField, updateTaskFields, deleteTask } from '../service';
import { startInProgressSession, endInProgressSession, hasInProgressSession, clearInProgressSession } from '../lib/inProgressTimer';

const useTaskManagement = () => {
    const [taskDays, setTaskDays] = useState([]);
    const [completedTasks, setCompletedTasks] = useState({});
    const [overdueTasks, setOverdueTasks] = useState({ overdue: [] });
    const [startDate, setStartDate] = useState(() => dayjs().startOf('day'));
    const [completedDate, setCompletedDate] = useState(dayjs().subtract(7, 'day'));

    // Fix for SSR/hydration mismatch: ensure startDate is set to client's today on mount
    useEffect(() => {
        const timer = setTimeout(() => {
            setStartDate(dayjs().startOf('day'));
        }, 0);
        return () => clearTimeout(timer);
    }, []);


    // Helper to sort tasks by date then dayOrder
    const sortTasks = useCallback((tasks) => {
        return [...tasks].sort((a, b) => {
            if (a.taskDate !== b.taskDate) {
                return a.taskDate.localeCompare(b.taskDate);
            }
            return a.dayOrder - b.dayOrder;
        });
    }, []);

    const fetchTasks = useCallback(async () => {
        try {
            const response = await getTasks("bydate");
            // Handle case where response or itemsByDate might be undefined
            if (!response || !response.itemsByDate) {
                console.warn("Invalid response structure from getTasks");
                return;
            }

            const today = dayjs().format("YYYY-MM-DD")

            const newCompletedTasks = {};
            const newOverdueTasks = { overdue: [] };
            const newTaskDays = {};
            for (const date in response.itemsByDate) {
                const tasks = response.itemsByDate[date];
                if (date < today) {
                    // If date has passed
                    tasks.forEach(task => {
                        if (task.complete) {
                            if (!newCompletedTasks[date]) {
                                newCompletedTasks[date] = [];
                            }
                            newCompletedTasks[date].push(task);
                        } else {
                            newOverdueTasks.overdue.push(task);
                        }
                    });
                }
                else {
                    tasks.forEach(task => {
                        // Add to completedTasks if complete
                        if (task.complete) {
                            if (!newCompletedTasks[date]) {
                                newCompletedTasks[date] = [];
                            }
                            newCompletedTasks[date].push(task);
                        }
                        // Always add to taskDays so completed tasks remain visible in Upcoming/Today views
                        if (!newTaskDays[date]) {
                            newTaskDays[date] = [];
                        }
                        newTaskDays[date].push(task);
                    });
                }
            }
            setCompletedTasks(newCompletedTasks);
            newOverdueTasks.overdue = sortTasks(newOverdueTasks.overdue);

            // Sort each date's tasks by dayOrder
            for (const date in newTaskDays) {
                newTaskDays[date].sort((a, b) => a.dayOrder - b.dayOrder);
            }

            setOverdueTasks(newOverdueTasks);
            setTaskDays(newTaskDays);
            return true;
        } catch (error) {
            console.error("Error fetching tasks:", error);
            return false;
        }
    }, [sortTasks]);

    useEffect(() => {
        const timer = setTimeout(() => fetchTasks(), 0);
        return () => clearTimeout(timer);
    }, [fetchTasks]);

    const addToFrontend = (task) => {
        // Handle case where task is undefined or missing taskDate
        if (!task || !task.taskDate) {
            console.warn("Invalid task object in addToFrontend:", task);
            return;
        }

        if (task.taskDate < dayjs().format("YYYY-MM-DD")) {
            const updatedOverdue = sortTasks([...(overdueTasks.overdue || []), task]);
            setOverdueTasks(prevTaskDays => ({
                ...prevTaskDays,
                overdue: updatedOverdue
            }));
        }
        else {
            const updatedTaskDaysForDate = [
                ...(taskDays[task.taskDate] || []),
                task
            ].sort((a, b) => a.dayOrder - b.dayOrder);

            setTaskDays(prevTaskDays => ({
                ...prevTaskDays,
                [task.taskDate]: updatedTaskDaysForDate
            }));
        }
    }

    // Look up a task's current state by id across overdue and taskDays
    const findTask = (id) => {
        const targetId = id ? id.toString() : '';
        for (const date in taskDays) {
            const task = taskDays[date].find(t => t.id.toString() === targetId);
            if (task) return task;
        }
        return (overdueTasks.overdue || []).find(t => t.id.toString() === targetId) || null;
    };

    const [practiceRequest, setPracticeRequest] = useState(null);
    const updateTask = async (id, field, value, date) => {
        const today = dayjs().format("YYYY-MM-DD");
        const isOverdue = date < today;
        const task = findTask(id);
        const logPractice = field === 'complete' && value === true && task?.skillId != null && !task.complete;
        let practice = {};
        if (logPractice && (task.practiceOccurrenceId != null || (!task.timeTaken && !task.estimatedMinutes && !hasInProgressSession(id)))) {
            practice = await new Promise(resolve => setPracticeRequest({ resolve, name: task.name }));
            setPracticeRequest(null);
            if (!practice) return { cancelled: true };
        }

        // Session timing: marking in progress starts a session; closing it
        // (unmarking or completing) folds the elapsed wall time into timeTaken.
        let closedTimeTaken = null;
        if (field === "inProgress" && value === true) {
            startInProgressSession(id);
        } else if ((field === "inProgress" && value === false) || (field === "complete" && value === true)) {
            const elapsed = endInProgressSession(id, logPractice);
            if (elapsed !== null) {
                const target = findTask(id);
                if (target) {
                    closedTimeTaken = (target.timeTaken || 0) + elapsed;
                }
            }
        }
        const timeTakenUpdate = closedTimeTaken !== null ? { timeTaken: closedTimeTaken } : {};

        const targetId = id ? id.toString() : '';

        if (field === 'estimatedMinutes') {
            try {
                const saved = await updateField(id, field, value);
                if (saved?.status?.startsWith("Error")) throw new Error(saved.status);
                const sync = days => Object.fromEntries(Object.entries(days).map(([key, tasks]) =>
                    [key, tasks.map(t => String(t.id) === targetId ? {...t, estimatedMinutes: value} : t)]));
                setTaskDays(sync);
                setCompletedTasks(sync);
                setOverdueTasks(sync);
                return { failed: false };
            } catch {
                return { failed: true };
            }
        }

        // 1. Update UI immediately (optimistic update)
        if (field === "complete") {
            if (value === true) {
                // Clear inProgress in the same update — a separate sequential
                // updateTask call would read stale state and re-apply it.
                const markComplete = (task) =>
                    task.id.toString() === targetId
                        ? { ...task, complete: true, inProgress: false, ...timeTakenUpdate }
                        : task;

                // Task is being marked as complete
                if (isOverdue) {
                    const updatedOverdue = { ...overdueTasks };
                    updatedOverdue.overdue = (updatedOverdue.overdue || []).map(markComplete);
                    updatedOverdue.overdue = sortTasks(updatedOverdue.overdue);
                    setOverdueTasks(updatedOverdue);
                } else {
                    const updatedTaskDays = { ...taskDays };
                    if (updatedTaskDays[date]) {
                        updatedTaskDays[date] = updatedTaskDays[date].map(markComplete);
                        setTaskDays(updatedTaskDays);
                    }
                }

                // ALSO add to completedTasks so it appears in Completed section
                let taskToComplete = null;
                if (isOverdue) {
                    taskToComplete = (overdueTasks.overdue || []).find(t => t.id.toString() === targetId);
                } else if (taskDays[date]) {
                    taskToComplete = taskDays[date].find(t => t.id.toString() === targetId);
                }

                if (taskToComplete) {
                    const updatedCompletedTasks = { ...completedTasks };
                    if (!updatedCompletedTasks[date]) {
                        updatedCompletedTasks[date] = [];
                    }
                    if (!updatedCompletedTasks[date].some(t => t.id.toString() === targetId)) {
                        updatedCompletedTasks[date].push({ ...taskToComplete, complete: true, inProgress: false, ...timeTakenUpdate });
                    }
                    setCompletedTasks(updatedCompletedTasks);
                }
            } else {
                // Task is being unmarked (uncompleted)
                if (isOverdue) {
                    const updatedOverdue = { ...overdueTasks };
                    updatedOverdue.overdue = (updatedOverdue.overdue || []).map(task =>
                        task.id.toString() === targetId ? { ...task, complete: false } : task
                    );
                    updatedOverdue.overdue = sortTasks(updatedOverdue.overdue);
                    setOverdueTasks(updatedOverdue);
                } else {
                    const updatedTaskDays = { ...taskDays };
                    if (updatedTaskDays[date]) {
                        updatedTaskDays[date] = updatedTaskDays[date].map(task =>
                            task.id.toString() === targetId ? { ...task, complete: false } : task
                        );
                        setTaskDays(updatedTaskDays);
                    }
                }

                // Remove from completedTasks
                const updatedCompletedTasks = { ...completedTasks };
                if (updatedCompletedTasks[date]) {
                    updatedCompletedTasks[date] = updatedCompletedTasks[date].filter(task => task.id.toString() !== targetId);
                    setCompletedTasks(updatedCompletedTasks);
                }
            }
        } else {
            // For non-complete field updates, update task across overdue and taskDays
            if (isOverdue) {
                const updatedOverdue = { ...overdueTasks };
                updatedOverdue.overdue = (updatedOverdue.overdue || []).map(task =>
                    task.id.toString() === targetId ? { ...task, [field]: value, ...timeTakenUpdate } : task
                );
                updatedOverdue.overdue = sortTasks(updatedOverdue.overdue);
                setOverdueTasks(updatedOverdue);
            }

            const updatedTaskDays = { ...taskDays };
            for (const d in updatedTaskDays) {
                updatedTaskDays[d] = updatedTaskDays[d].map((task) =>
                    task.id.toString() === targetId ? { ...task, [field]: value, ...timeTakenUpdate } : task
                );
            }
            setTaskDays(updatedTaskDays);
        }

        // 2. Send to backend async
        if (closedTimeTaken !== null && !logPractice) {
            updateField(id, "timeTaken", closedTimeTaken)
                .catch((error) => {
                    console.error(`Error updating timeTaken for task ${id}:`, error);
                });
        }
        const mutation = logPractice
            ? updateTaskFields(id, { complete: 'true', inProgress: 'false', ...timeTakenUpdate, ...practice })
            : updateField(id, field, value);
        return mutation
            .then(async (result) => {
                if (result?.status?.startsWith("Error")) throw new Error(result.status);
                if (logPractice) clearInProgressSession(id);
                // Persist inProgress clear alongside complete so refetch matches UI
                if (field === "complete" && value === true) {
                    updateField(id, "inProgress", false).catch((error) => {
                        console.error(`Error clearing inProgress for task ${id}:`, error);
                    });
                    // Backend generates the next recurrence occurrence (or returns
                    // null when the rule is invalid / a duplicate already exists).
                    const nextTask = result?.nextTask ?? null;
                    if (nextTask) {
                        addToFrontend(nextTask);
                    }
                }
                // Reopen may delete an untouched deferred clone on the backend;
                // refetch so the clone disappears from local lists immediately.
                if (field === "complete" && value === false) {
                    await fetchTasks().catch((error) => {
                        console.error("Error refreshing tasks after reopen:", error);
                    });
                }
                return {
                    warning: result?.warning || null,
                    nextTask: result?.nextTask || null,
                    failed: false,
                };
            })
            .catch((error) => {
                if (logPractice) { fetchTasks(); window.alert("Could not log practice. Please try again."); }
                console.error(`Error updating task with id ${id}:`, error);
                return { warning: null, nextTask: null, failed: true };
            });
    };

    const updateBackend = async (id, field, value) => {
        try {
            await updateField(id, field, value);
        } catch (error) {
            console.error(`Error updating task with id ${id}:`, error);
        }
    }

    const removeTask = async (taskId, date, update = false) => {
        const targetId = taskId ? taskId.toString() : '';
        clearInProgressSession(taskId);
        try {
            const task_completed = await deleteTask(taskId);

            if (task_completed) {
                const newCompletedTasks = { ...completedTasks };
                for (const d in newCompletedTasks) {
                    newCompletedTasks[d] = newCompletedTasks[d].filter((task) => task.id.toString() !== targetId);
                }
                if (!update && date && newCompletedTasks[date]) {
                    newCompletedTasks[date].forEach((task, index) => {
                        task.dayOrder = index + 1;
                        updateBackend(task.id, "dayOrder", index + 1);
                    });
                }
                setCompletedTasks(newCompletedTasks);
            }
            else {
                // Remove from overdue
                setOverdueTasks(prevOverdue => ({
                    ...prevOverdue,
                    overdue: (prevOverdue.overdue || []).filter((task) => task.id.toString() !== targetId)
                }));

                // Remove from taskDays across all dates
                setTaskDays(prevTaskDays => {
                    const updatedTaskDays = { ...prevTaskDays };
                    for (const d in updatedTaskDays) {
                        updatedTaskDays[d] = updatedTaskDays[d].filter((task) => task.id.toString() !== targetId);
                        if (!update && d === date) {
                            updatedTaskDays[d].forEach((task, index) => {
                                task.dayOrder = index + 1;
                                updateBackend(task.id, "dayOrder", index + 1);
                            });
                        }
                    }
                    return updatedTaskDays;
                });
            }
        } catch (error) {
            console.error(`Error deleting task with id ${taskId}:`, error);
        }
    };

    const moveTask = (taskId, destDate, predecessorTaskId = null) => {
        // Find source task
        let sourceTask = null;
        let sourceDate = null;
        let isOverdue = false;

        // Check overdue first
        const overdueIndex = overdueTasks.overdue.findIndex(t => t.id.toString() === taskId);
        if (overdueIndex !== -1) {
            sourceTask = overdueTasks.overdue[overdueIndex];
            isOverdue = true;
        } else {
            // Check taskDays
            for (const date in taskDays) {
                const index = taskDays[date].findIndex(t => t.id.toString() === taskId);
                if (index !== -1) {
                    sourceTask = taskDays[date][index];
                    sourceDate = date;
                    break;
                }
            }
        }

        if (!sourceTask) {
            console.error("Source task not found:", taskId);
            return;
        }

        // Calculate the new destination list for both frontend and backend
        let currentDestList = [...(taskDays[destDate] || [])].sort((a, b) => a.dayOrder - b.dayOrder);

        // Remove source task if it's in the destination date
        if (!isOverdue && sourceDate === destDate) {
            currentDestList = currentDestList.filter(t => t.id.toString() !== taskId);
        }

        // Find insert position based on predecessor
        let insertIndex = 0;
        if (predecessorTaskId) {
            const predIndex = currentDestList.findIndex(t => t.id.toString() === predecessorTaskId);
            if (predIndex !== -1) {
                insertIndex = predIndex + 1;
            }
        }

        // Create the task to move with updated date
        const taskToMove = { ...sourceTask, taskDate: destDate };

        // Insert at the correct position
        currentDestList.splice(insertIndex, 0, taskToMove);

        // Calculate new dayOrder values
        const updatedDestList = currentDestList.map((t, i) => ({
            ...t,
            dayOrder: i + 1
        }));

        // 1. Remove from source (if overdue)
        if (isOverdue) {
            const updatedOverdue = { ...overdueTasks };
            updatedOverdue.overdue = updatedOverdue.overdue.filter(t => t.id.toString() !== taskId);
            setOverdueTasks(updatedOverdue);
        }

        // 2. Update destination with the calculated list
        setTaskDays(prevTaskDays => {
            const newTaskDays = { ...prevTaskDays };

            // Remove from source if it was in taskDays
            if (!isOverdue && sourceDate) {
                newTaskDays[sourceDate] = (newTaskDays[sourceDate] || []).filter(t => t.id.toString() !== taskId);
            }

            // Set the new destination list
            newTaskDays[destDate] = updatedDestList;

            return newTaskDays;
        });

        // 3. Update Backend
        const backendPromises = [];

        backendPromises.push(
            updateField(taskId, "taskDate", destDate)
                .catch(err => {
                    console.error(`Error updating taskDate for ${taskId}:`, err);
                    throw err;
                })
        );

        // Update dayOrder for all tasks in the destination using the same calculated values
        updatedDestList.forEach((t, i) => {
            backendPromises.push(
                updateField(t.id, "dayOrder", i + 1)
                    .catch(err => {
                        console.error(`Error updating dayOrder for ${t.id}:`, err);
                        throw err;
                    })
            );
        });

        Promise.all(backendPromises).catch(err => {
            console.error('Backend sync failed during moveTask:', err);
        });
    };

    return {
        taskDays,
        setTaskDays,
        practiceRequest,
        completedTasks,
        setCompletedTasks,
        overdueTasks,
        setOverdueTasks,
        startDate,
        setStartDate,
        completedDate,
        setCompletedDate,
        fetchTasks,
        addToFrontend,
        updateTask,
        removeTask,
        moveTask,
        updateBackend
    };
};

export default useTaskManagement;
