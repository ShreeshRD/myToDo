import { act, renderHook } from '@testing-library/react';
import { StopwatchProvider, useStopwatch } from './StopwatchContext';
import { getWorkTimer } from '../service';

const mockFetch = jest.fn().mockResolvedValue(true);
jest.mock('./TaskContext', () => ({ useTasks: () => ({ fetchTasks: mockFetch }) }));
jest.mock('../service', () => ({ getWorkTimer: jest.fn() }));

afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    jest.clearAllMocks();
});

test('timer polling preserves active work during an outage and recovers on reconnect', async () => {
    jest.useFakeTimers();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const error = jest.spyOn(console, 'error');
    const now = Date.now();
    getWorkTimer.mockResolvedValueOnce({ id: 'work', serverNow: now, startedAt: now, cutoff: now + 60000 })
        .mockRejectedValueOnce({ code: 'ERR_NETWORK' })
        .mockRejectedValueOnce({ code: 'ERR_NETWORK' })
        .mockResolvedValue(null);
    const { result } = renderHook(() => useStopwatch(), { wrapper: StopwatchProvider });
    await act(async () => {});
    await act(async () => { jest.advanceTimersByTime(15000); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(getWorkTimer).toHaveBeenCalledTimes(3);
    expect(result.current.active.id).toBe('work');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(result.current.active).toBeNull();
    expect(mockFetch).toHaveBeenCalledTimes(1);
});

test('failed focus refresh keeps the retry and direct sync resets the outage', async () => {
    jest.useFakeTimers();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const offline = { code: 'ERR_NETWORK' };
    getWorkTimer.mockRejectedValueOnce(offline).mockRejectedValueOnce(offline)
        .mockRejectedValueOnce(offline).mockResolvedValueOnce(null)
        .mockRejectedValueOnce(offline).mockResolvedValue(null);
    const { result } = renderHook(() => useStopwatch(), { wrapper: StopwatchProvider });
    await act(async () => {});
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(getWorkTimer).toHaveBeenCalledTimes(3);
    await act(async () => { await result.current.sync(); });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await act(async () => { jest.advanceTimersByTime(2000); });
    expect(getWorkTimer).toHaveBeenCalledTimes(6);
    expect(warn).toHaveBeenCalledTimes(2);
});
