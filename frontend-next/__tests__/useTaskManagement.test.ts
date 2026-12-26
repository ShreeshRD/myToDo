/**
 * Unit tests for useTaskManagement hook
 * Tests for bug fixes related to recurring tasks and task updates
 */

import { renderHook, act, waitFor } from '@testing-library/react';

// Mock the service module
jest.mock('../service', () => ({
    getTasks: jest.fn(),
    updateField: jest.fn(),
    deleteTask: jest.fn(),
}));

// Import after mocking
import useTaskManagement from '../hooks/useTaskManagement';
import { getTasks, updateField, deleteTask } from '../service';
import dayjs from 'dayjs';

// Define interfaces for type safety
interface Task {
    id: number;
    name: string;
    complete: boolean;
    taskDate: string;
    category?: string;
    repeatType?: string;
    repeatDuration?: number;
    dayOrder?: number;
    [key: string]: unknown;
}

interface TaskManagementHook {
    taskDays: Record<string, Task[]>;
    completedTasks: Record<string, Task[]>;
    overdueTasks: { overdue: Task[] };
    updateTask: (id: number | string, field: string, value: unknown, date: string) => Promise<{ warning: string | null; nextTask: Task | null }>;
    moveTask: (taskId: string, destDate: string, predecessorTaskId: string | null) => void;
    removeTask: (taskId: number, date: string) => Promise<boolean>;
    fetchTasks: () => Promise<void>;
    [key: string]: unknown;
}

describe('useTaskManagement Hook', () => {
    const mockGetTasks = getTasks as jest.Mock;
    const mockUpdateField = updateField as jest.Mock;
    const mockDeleteTask = deleteTask as jest.Mock;

    const today = dayjs().format('YYYY-MM-DD');
    const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD');
    const tomorrow = dayjs().add(1, 'day').format('YYYY-MM-DD');

    beforeEach(() => {
        jest.clearAllMocks();
        localStorage.clear(); // Prevent state bleed via snapshot/pending changes stored in localStorage
        mockGetTasks.mockResolvedValue({
            itemsByDate: {}
        });
    });

    describe('fetchTasks', () => {
        it('should separate completed and incomplete tasks correctly', async () => {
            const mockTasks = {
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Complete Task', complete: true, taskDate: today },
                        { id: 2, name: 'Incomplete Task', complete: false, taskDate: today },
                    ],
                    [yesterday]: [
                        { id: 3, name: 'Overdue Task', complete: false, taskDate: yesterday },
                        { id: 4, name: 'Past Complete', complete: true, taskDate: yesterday },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            // Both complete and incomplete tasks should be in taskDays for today (Bug fix verification)
            expect(result.current.taskDays[today]).toHaveLength(2);

            // Completed tasks should also be in completedTasks
            expect(result.current.completedTasks[today]).toBeDefined();
            expect(result.current.completedTasks[today]).toHaveLength(1);

            // Overdue incomplete tasks should be in overdueTasks
            expect(result.current.overdueTasks.overdue).toHaveLength(1);
            expect(result.current.overdueTasks.overdue[0].id).toBe(3);
        });

        it('should handle empty response gracefully', async () => {
            mockGetTasks.mockResolvedValue({ itemsByDate: {} });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(mockGetTasks).toHaveBeenCalled();
            });

            // Initial state can be [] or {} depending on hook initialization
            const taskDays = result.current.taskDays;
            const isEmpty = Array.isArray(taskDays)
                ? taskDays.length === 0
                : Object.keys(taskDays).length === 0;
            expect(isEmpty).toBe(true);
            expect(result.current.overdueTasks.overdue).toEqual([]);
        });
    });

    describe('updateTask', () => {
        it('should update task in place when marking as complete', async () => {
            const mockTasks = {
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Task 1', complete: false, taskDate: today, repeatType: 'NONE' },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);
            mockUpdateField.mockResolvedValue({
                id: 1,
                name: 'Task 1',
                complete: true,
                taskDate: today,
                repeatType: 'NONE',
                assignedTime: '12:00:00'
            });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            await act(async () => {
                await result.current.updateTask(1, 'complete', true, today);
            });

            // Task should be updated in taskDays
            expect(result.current.taskDays[today][0].complete).toBe(true);

            // Completing must clear inProgress so in-progress CSS does not stick
            expect(result.current.taskDays[today][0].inProgress).toBe(false);

            // Task should also appear in completedTasks
            expect(result.current.completedTasks[today]).toHaveLength(1);
            expect(result.current.completedTasks[today][0].inProgress).toBe(false);
        });

        it('should clear inProgress when marking an in-progress task complete', async () => {
            const mockTasks = {
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'In Progress Task', complete: false, inProgress: true, taskDate: today, repeatType: 'NONE' },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);
            mockUpdateField.mockResolvedValue({
                id: 1,
                name: 'In Progress Task',
                complete: true,
                inProgress: false,
                taskDate: today,
                repeatType: 'NONE'
            });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]?.[0]?.inProgress).toBe(true);
            });

            await act(async () => {
                await result.current.updateTask(1, 'complete', true, today);
            });

            expect(result.current.taskDays[today][0].complete).toBe(true);
            expect(result.current.taskDays[today][0].inProgress).toBe(false);
            expect(result.current.completedTasks[today][0].inProgress).toBe(false);
            expect(mockUpdateField).toHaveBeenCalledWith(1, 'inProgress', false);
        });

        it('should update category without creating duplicate (Bug 417)', async () => {
            const mockTasks = {
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Task 1', complete: true, category: 'OldProject', taskDate: today },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);
            mockUpdateField.mockResolvedValue({
                id: 1,
                name: 'Task 1',
                complete: true,
                category: 'NewProject',
                taskDate: today
            });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            await act(async () => {
                await result.current.updateTask(1, 'category', 'NewProject', today);
            });

            // Should still only have one task (no duplicate)
            expect(result.current.taskDays[today]).toHaveLength(1);
            expect(result.current.taskDays[today][0].category).toBe('NewProject');
        });

        it('should update overdue task correctly', async () => {
            const mockTasks = {
                itemsByDate: {
                    [yesterday]: [
                        { id: 1, name: 'Overdue Task', complete: false, taskDate: yesterday },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);
            mockUpdateField.mockResolvedValue({
                id: 1,
                name: 'Updated Overdue',
                complete: false,
                taskDate: yesterday
            });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.overdueTasks.overdue).toHaveLength(1);
            });

            await act(async () => {
                await result.current.updateTask(1, 'taskName', 'Updated Overdue', yesterday);
            });

            expect(result.current.overdueTasks.overdue[0].taskName).toBe('Updated Overdue');
        });
    });

    describe('server-side recurrence (nextTask from backend)', () => {
        it('adds the backend-provided next occurrence to the UI', async () => {
            const existingTask = {
                id: 1,
                name: 'Recurring Task',
                category: 'Work',
                complete: false,
                taskDate: today,
                repeatType: 'EVERY_X_DAYS',
                repeatDuration: 1
            };
            const nextTask = {
                id: 2,
                name: 'Recurring Task',
                category: 'Work',
                complete: false,
                taskDate: tomorrow,
                repeatType: 'EVERY_X_DAYS',
                repeatDuration: 1,
                dayOrder: 1
            };

            mockGetTasks.mockResolvedValue({
                itemsByDate: {
                    [today]: [{ ...existingTask }]
                }
            });
            mockUpdateField.mockResolvedValue({
                status: 'Updated',
                item: { ...existingTask, complete: true },
                nextTask
            });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            await act(async () => {
                await result.current.updateTask(1, 'complete', true, today);
            });

            // Next occurrence appears without any frontend addTask call
            expect(result.current.taskDays[tomorrow]).toHaveLength(1);
            expect(result.current.taskDays[tomorrow][0].id).toBe(2);
            expect(result.current.taskDays[tomorrow][0].complete).toBe(false);
            expect(mockUpdateField).toHaveBeenCalledWith(1, 'complete', true);
        });

        it('does not invent a next occurrence when backend returns none', async () => {
            mockGetTasks.mockResolvedValue({
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Plain Task', complete: false, taskDate: today, repeatType: 'NONE' },
                    ]
                }
            });
            mockUpdateField.mockResolvedValue({
                status: 'Updated',
                item: { id: 1, name: 'Plain Task', complete: true, taskDate: today, repeatType: 'NONE' },
                nextTask: null
            });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            await act(async () => {
                await result.current.updateTask(1, 'complete', true, today);
            });

            expect(result.current.taskDays[today]).toHaveLength(1);
            expect(result.current.taskDays[today][0].complete).toBe(true);
            expect(mockUpdateField).not.toHaveBeenCalledWith(1, 'taskDate', expect.anything());
        });
    });

    describe('moveTask - Bug 652 reordering fix', () => {
        it('should correctly reorder tasks within same date', async () => {
            const mockTasks = {
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Task 1', dayOrder: 1, taskDate: today },
                        { id: 2, name: 'Task 2', dayOrder: 2, taskDate: today },
                        { id: 3, name: 'Task 3', dayOrder: 3, taskDate: today },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toHaveLength(3);
            });

            // Move task 1 after task 2
            await act(async () => {
                result.current.moveTask('1', today, '2');
            });

            // Verify updateField was called for dayOrder updates
            expect(mockUpdateField).toHaveBeenCalled();
        });

        it('should move overdue task to current date', async () => {
            const mockTasks = {
                itemsByDate: {
                    [yesterday]: [
                        { id: 1, name: 'Overdue Task', dayOrder: 1, taskDate: yesterday, complete: false },
                    ],
                    [today]: []
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.overdueTasks.overdue).toHaveLength(1);
            });

            await act(async () => {
                result.current.moveTask('1', today, null);
            });

            // Task should be removed from overdue
            expect(result.current.overdueTasks.overdue).toHaveLength(0);

            // Task should be added to today
            expect(result.current.taskDays[today]).toHaveLength(1);
        });
    });

    describe('removeTask', () => {
        it('removes completed tasks from both Today and the completed list', async () => {
            const task = { id: 7, name: 'Done', taskDate: today, complete: true };
            mockGetTasks.mockResolvedValue({ itemsByDate: { [today]: [task] } });
            mockDeleteTask.mockResolvedValue(true);
            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };
            await waitFor(() => expect(result.current.completedTasks[today]).toHaveLength(1));
            await act(async () => { await result.current.removeTask(7, today); });
            expect(result.current.taskDays[today]).toEqual([]);
            expect(result.current.completedTasks[today]).toEqual([]);
        });

        it('should remove incomplete task from taskDays', async () => {
            const mockTasks = {
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Task 1', complete: false, taskDate: today, dayOrder: 1 },
                        { id: 2, name: 'Task 2', complete: false, taskDate: today, dayOrder: 2 },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);
            mockDeleteTask.mockResolvedValue(false); // false = was incomplete

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toHaveLength(2);
            });

            await act(async () => {
                await result.current.removeTask(1, today);
            });

            expect(result.current.taskDays[today]).toHaveLength(1);
            expect(result.current.taskDays[today][0].id).toBe(2);
        });

        it('should remove overdue task from overdueTasks', async () => {
            const mockTasks = {
                itemsByDate: {
                    [yesterday]: [
                        { id: 1, name: 'Overdue Task', complete: false, taskDate: yesterday },
                    ]
                }
            };
            mockGetTasks.mockResolvedValue(mockTasks);
            mockDeleteTask.mockResolvedValue(false);

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.overdueTasks.overdue).toHaveLength(1);
            });

            await act(async () => {
                await result.current.removeTask(1, yesterday);
            });

            expect(result.current.overdueTasks.overdue).toHaveLength(0);
        });
    });

    describe('in-progress time tracking', () => {
        const baseNow = new Date('2026-10-27T12:00:00').getTime();
        let nowSpy: jest.SpyInstance<number, []>;

        beforeEach(() => {
            nowSpy = jest.spyOn(Date, 'now').mockReturnValue(baseNow);
        });

        afterEach(() => {
            nowSpy.mockRestore();
        });

        it('records timeTaken from the in-progress mark to completion', async () => {
            mockGetTasks.mockResolvedValue({
                itemsByDate: {
                    [today]: [
                        { id: 1, name: 'Timed Task', complete: false, taskDate: today, repeatType: 'NONE' },
                    ]
                }
            });
            mockUpdateField.mockResolvedValue({ id: 1 });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            await act(async () => {
                result.current.updateTask(1, 'inProgress', true, today);
            });
            expect(mockUpdateField).toHaveBeenCalledWith(1, 'inProgress', true);

            // Two minutes pass before the task is completed
            nowSpy.mockReturnValue(baseNow + 120000);

            await act(async () => {
                result.current.updateTask(1, 'complete', true, today);
            });

            expect(mockUpdateField).toHaveBeenCalledWith(1, 'timeTaken', 120000);
            expect(result.current.taskDays[today][0].timeTaken).toBe(120000);
            expect(result.current.completedTasks[today][0].timeTaken).toBe(120000);
        });

        it('accumulates paused segments without double counting', async () => {
            mockGetTasks.mockResolvedValue({
                itemsByDate: {
                    [today]: [
                        { id: 2, name: 'Segmented Task', complete: false, taskDate: today, repeatType: 'NONE' },
                    ]
                }
            });
            mockUpdateField.mockResolvedValue({ id: 2 });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            // Run for 60s, then unmark in progress (pause)
            await act(async () => {
                result.current.updateTask(2, 'inProgress', true, today);
            });
            nowSpy.mockReturnValue(baseNow + 60000);
            await act(async () => {
                result.current.updateTask(2, 'inProgress', false, today);
            });

            expect(mockUpdateField).toHaveBeenCalledWith(2, 'timeTaken', 60000);
            expect(result.current.taskDays[today][0].timeTaken).toBe(60000);

            // Resume immediately, run 30s more, then complete — total must be
            // 90s (60 + 30), not the 150s a naive re-add would produce
            await act(async () => {
                result.current.updateTask(2, 'inProgress', true, today);
            });
            nowSpy.mockReturnValue(baseNow + 90000);
            await act(async () => {
                result.current.updateTask(2, 'complete', true, today);
            });

            expect(mockUpdateField).toHaveBeenCalledWith(2, 'timeTaken', 90000);
            expect(result.current.taskDays[today][0].timeTaken).toBe(90000);
            expect(result.current.completedTasks[today][0].timeTaken).toBe(90000);
        });

        it('does not add time when completing a task that was never marked in progress', async () => {
            mockGetTasks.mockResolvedValue({
                itemsByDate: {
                    [today]: [
                        { id: 3, name: 'Untimed Task', complete: false, taskDate: today, repeatType: 'NONE' },
                    ]
                }
            });
            mockUpdateField.mockResolvedValue({ id: 3 });

            const { result } = renderHook(() => useTaskManagement()) as unknown as { result: { current: TaskManagementHook } };

            await waitFor(() => {
                expect(result.current.taskDays[today]).toBeDefined();
            });

            nowSpy.mockReturnValue(baseNow + 300000);
            await act(async () => {
                result.current.updateTask(3, 'complete', true, today);
            });

            expect(mockUpdateField).not.toHaveBeenCalledWith(3, 'timeTaken', expect.anything());
            expect(result.current.taskDays[today][0].timeTaken).toBeUndefined();
        });
    });
});
