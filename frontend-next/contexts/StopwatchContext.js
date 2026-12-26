'use client'

import React, { createContext, useState, useContext, useEffect, useCallback, useRef } from 'react';
import { useTasks } from './TaskContext';
import { getWorkTimer, pauseWorkTimer } from '../service';

const StopwatchContext = createContext(null);
export const useStopwatch = () => useContext(StopwatchContext);

export const StopwatchProvider = ({ children }) => {
    const { fetchTasks } = useTasks();
    const [active, setActive] = useState(null);
    const [elapsed, setElapsed] = useState(0);
    const last = useRef();
    const needsRefresh = useRef(false);
    const request = useRef({ sequence: 0, disconnected: false, retry: undefined });

    const sync = useCallback(async () => {
        const seq = ++request.current.sequence;
        const state = await getWorkTimer();
        if (seq !== request.current.sequence) return;
        clearTimeout(request.current.retry);
        request.current.disconnected = false;
        const id = state?.id ?? null;
        const changed = last.current !== undefined && last.current !== id;
        last.current = id;
        setActive(state ? { ...state, offset: state.serverNow - Date.now() } : null);
        setElapsed(state ? Math.max(0, state.serverNow - state.startedAt) : 0);
        if (changed) needsRefresh.current = true;
        if (needsRefresh.current && await fetchTasks() && seq === request.current.sequence) {
            needsRefresh.current = false;
        }
    }, [fetchTasks]);

    useEffect(() => {
        const pending = request.current;
        const refresh = async () => {
            const result = sync();
            const sequence = pending.sequence;
            try {
                await result;
            } catch (error) {
                if (sequence !== pending.sequence) return;
                if (!['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error?.code)) {
                    console.error('Timer sync failed', error);
                    return;
                }
                if (!pending.disconnected) {
                    pending.disconnected = true;
                    console.warn('Timer connection lost. Retrying automatically.');
                    pending.retry = setTimeout(refresh, 2000);
                }
            }
        };
        refresh();
        const poll = setInterval(refresh, 15000);
        window.addEventListener('focus', refresh);
        window.addEventListener('online', refresh);
        window.addEventListener('todo:timer', refresh);
        return () => {
            ++pending.sequence;
            clearTimeout(pending.retry);
            pending.disconnected = false;
            clearInterval(poll);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('online', refresh);
            window.removeEventListener('todo:timer', refresh);
        };
    }, [sync]);

    useEffect(() => {
        if (!active) return;
        const tick = setInterval(() => {
            const now = Date.now() + active.offset;
            setElapsed(Math.max(0, Math.min(now, active.cutoff) - active.startedAt));
            if (now >= active.cutoff) {
                clearInterval(tick);
                window.dispatchEvent(new Event('todo:timer'));
            }
        }, 1000);
        return () => clearInterval(tick);
    }, [active, sync]);

    async function pause() {
        if (!active) return;
        try {
            await pauseWorkTimer(active.id);
            await sync();
        } catch {
            window.alert('Could not confirm the pause. Check the timer and try again.');
        }
    }

    return <StopwatchContext.Provider value={{ active, elapsed, pause, sync }}>
        {children}
    </StopwatchContext.Provider>;
};
