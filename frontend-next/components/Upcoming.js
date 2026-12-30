'use client'

import React, { useState, useEffect } from "react";
import dayjs from "dayjs";
import ToDoDay from "./ToDoDay";
import { DragDropContext } from "@hello-pangea/dnd";
import { useTasks } from "../contexts/TaskContext";

import { upcomingHeaderTarget, upcomingMove, upcomingRows } from '../lib/upcomingGroups';
import { moveUpcoming, ungroupUpcoming } from '../service';

function insertionIndex(rows, sourceId, target) {
    if (target.zone === 'first') return 0;
    const index = rows.filter(r => r.id !== sourceId).findIndex(r => r.id === target.id);
    return index + Number(target.zone === 'after' || (target.same && target.id.startsWith('group-')));
}

function Upcoming() {
    const { showPopup, fetchTasks, taskDays, overdueTasks, startDate, completedTasks } = useTasks();

    const [notice, setNotice] = useState('');
    const [saving, setSaving] = useState(false);
    const [stale, setStale] = useState(false);
    async function refreshBoard() {
        const refreshed = await fetchTasks();
        setStale(!refreshed);
        if (refreshed) setPending(null);
    }
    useEffect(() => {
        let day = dayjs().format('YYYY-MM-DD');
        const timer = setInterval(() => {
            const now = dayjs().format('YYYY-MM-DD');
            if (now !== day) { day = now; fetchTasks(); }
        }, 30000);
        return () => clearInterval(timer);
    }, [fetchTasks]);

    // The DnD library combines by the leading edge of the dragged rectangle.
    // For pointer input, use the actual pointer and hit-test against the original layout while rows slide.
    const pointer = React.useRef(null);
    const drag = React.useRef(null);
    const [fluid, setFluid] = useState(false);
    const [preview, setPreview] = useState(null);
    const [pending, setPending] = useState(null);
    useEffect(() => {
        // CSS translate moves the preview only. Subtract its current animated
        // offset so crossing a midpoint cannot oscillate between two slots.
        function bounds(el) {
            const rect = el.getBoundingClientRect();
            const dy = parseFloat(getComputedStyle(el).translate.split(' ')[1]) || 0;
            return {left:rect.left, right:rect.right, top:rect.top-dy, bottom:rect.bottom-dy, height:rect.height};
        }
        function track(e) {
            const point = e.touches?.[0] || e;
            pointer.current = { x: point.clientX, y: point.clientY };
            if (drag.current) highlight();
        }
        function highlight() {
            if (!drag.current || !pointer.current) return;
            const { x, y } = pointer.current;
            const hit = Array.from(document.querySelectorAll('.weekItems [data-upcoming-row]')).find(el => {
                const r = bounds(el);
                return el.dataset.upcomingRow !== drag.current.id && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
            });
            let target = null;
            if (hit) {
                const rect = bounds(hit);
                const ratio = (y - rect.top) / rect.height;
                const same = drag.current.group && hit.dataset.group === drag.current.group;
                const zone = drag.current.whole || same
                    ? (ratio < .5 ? 'before' : 'after')
                    : ratio < .23 ? 'before' : ratio > .77 ? 'after' : 'join';
                if (!(same && drag.current.whole)) {
                    target = {id:hit.dataset.upcomingRow, date:hit.dataset.column, zone, same};
                } else target = {cancel:true};
            }
            if (!hit) {
                target = upcomingHeaderTarget(document.querySelectorAll('.weekItems [data-upcoming-date]'), x, y, bounds);
            }
            if (!hit && !target) {
                const origin = document.querySelector('.weekItems .drag-slot');
                const r = origin && bounds(origin);
                if (r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) target = {cancel:true};
            }
            const active = drag.current;
            if (target?.date === active.date && target.zone !== 'join' && !active.whole &&
                (target.same || !active.group)) {
                // A standalone card can pass a box as one unit, or join it at the center.
                if (!active.group && hit?.dataset.group) {
                    const members = active.rows.filter(r => r.task.upcomingGroup === hit.dataset.group);
                    target.id = (target.zone === 'before' ? members[0] : members.at(-1)).id;
                }
                const {rows, index} = active;
                const to = insertionIndex(rows, active.id, target);
                const slot = document.querySelector('.weekItems .drag-slot');
                if (slot && to !== index) {
                    const offsets = {};
                    const direction = Math.sign(to - index);
                    const origin = bounds(slot);
                    let distance = 0;
                    let shift;
                    for (let i = index + direction; i !== to + direction; i += direction) {
                        const id = rows[i].id;
                        const card = document.querySelector('.weekItems [data-upcoming-row="' + id + '"]');
                        const box = bounds(card);
                        // Measure the actual spacing, including collapsed card margins.
                        shift ??= direction > 0 ? origin.top - box.top : origin.bottom - box.bottom;
                        offsets[id] = shift;
                        distance = direction > 0 ? box.bottom - origin.bottom : box.top - origin.top;
                    }
                    target.slide = {offsets, distance, to, index};
                }
            }
            drag.current.target = target;
            setPreview(target);
        }
        const events = ['mousemove', 'touchmove'];
        events.forEach(name => window.addEventListener(name, track, true));
        window.addEventListener('scroll', highlight, true);
        return () => {
            events.forEach(name => window.removeEventListener(name, track, true));
            window.removeEventListener('scroll', highlight, true);
        };
    }, []);

    // Track client-side mount to avoid SSR date mismatch
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => setMounted(true), 0);
        return () => clearTimeout(timer);
    }, []);

    // Don't render date-dependent content until mounted on the client
    // This prevents static HTML from having stale build-time dates
    if (!mounted) {
        return (
            <div className={`weekItems ${showPopup ? 'inactive' : ''}`}>
                {/* Loading placeholder - will be replaced immediately on client mount */}
            </div>
        );
    }

    // Compute dates starting from startDate (which defaults to today but can be shifted)
    const dates = Array.from({ length: 7 }, (_, index) => {
        return startDate.add(index, 'day').format('YYYY-MM-DD');
    });

    const todayStr = dayjs().format('YYYY-MM-DD');

    const columns = {};
    const done = {};
    if (overdueTasks.overdue.length) columns.Overdue = upcomingRows(overdueTasks.overdue);
    for (const date of dates) {
        const tasks = (date < todayStr ? completedTasks : taskDays)[date] || [];
        const sorted = [...tasks].sort((a,b) => a.dayOrder - b.dayOrder);
        done[date] = sorted.filter(task => task.complete);
        columns[date] = upcomingRows(sorted.filter(task => !task.complete));
    }

    if (pending) columns[pending.date] = pending.rows;

    async function dissolve(task) {
        if (stale || saving || drag.current) return;
        setSaving(true);
        setNotice('');
        try {
            await ungroupUpcoming(task.taskDate, task.upcomingGroup);
        } catch {
            setNotice('Could not ungroup tasks. Check the refreshed list and try again.');
        } finally {
            try { await refreshBoard(); } finally { setSaving(false); }
        }
    }

    async function onDrop(result) {
        const target = drag.current?.target;
        setFluid(false);
        drag.current = null;
        setPreview(null);
        if (result.mode === 'FLUID' && result.reason === 'DROP') {
            const drop = result.destination || result.combine;
            if (target?.cancel || !drop && !target) return;
            if (target && columns[target.date]) {
                const index = insertionIndex(columns[target.date], result.draggableId, target);
                result = target.zone === 'join'
                    ? {...result, combine: {droppableId:target.date, draggableId:target.id}, destination:null}
                    : {...result, combine:null, destination:{droppableId:target.date, index, reorder: Boolean(target.same)}};
            } else if (drop && result.combine) {
                result = {...result, combine:null, destination:{droppableId:drop.droppableId, index:columns[drop.droppableId].length}};
            }
        }
        const move = upcomingMove(result, columns);
        if (!move || saving || (move.date < todayStr && (result.combine || result.destination).droppableId !== 'Overdue')) return;
        if (target?.slide) {
            const {index, to} = target.slide;
            const tasks = [...columns[target.date]];
            tasks.splice(to, 0, tasks.splice(index, 1)[0]);
            setPending({date:target.date, rows:upcomingRows(tasks.filter(r => !r.handle).map(r => r.task))});
        }
        setSaving(true);
        setNotice('');
        try {
            await moveUpcoming(move);
        } catch {
            setNotice('Could not move tasks. Check the refreshed list and try again.');
        } finally {
            await refreshBoard();
            setSaving(false);
        }
    }

    return (
        <DragDropContext onBeforeCapture={({mode}) => setFluid(mode === 'FLUID')} onDragStart={start => {
            if (start.mode === 'FLUID') {
                const row = columns[start.source.droppableId][start.source.index];
                drag.current = {id:start.draggableId, group:row.task.upcomingGroup, whole:row.handle,
                    date:start.source.droppableId, rows:columns[start.source.droppableId], index:start.source.index};
            }
        }} onDragEnd={onDrop}>
            <div className={`weekItems ${showPopup ? 'inactive' : ''}`}>
                {stale && <button className="move-warning" onClick={refreshBoard}>Refresh failed. Retry loading tasks</button>}
                {!stale && notice && <button className="move-warning" onClick={() => setNotice('')}>{notice}</button>}
                {Object.entries(columns).map(([date,rows]) => (
                    <ToDoDay key={date} id={date === 'Overdue' ? 100 : dates.indexOf(date)}
                        date={date} rows={rows} dissolve={dissolve} preview={preview} fluid={fluid} saving={saving || stale} past={date !== 'Overdue' && date < todayStr}
                        done={done[date]} overdueCount={date < todayStr
                            ? overdueTasks.overdue.filter(task => task.taskDate === date).length : 0}
                        tasks={rows.filter(r => !r.handle).map(r => r.task)} />
                ))}
            </div>
        </DragDropContext>
    );
}

export default Upcoming;
