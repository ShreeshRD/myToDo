'use client';

import React from 'react';
import { useUI } from '../contexts/UIContext';
import { dayCapacitySegments, formatMinutes } from '../lib/taskHelpers';
import { DAY_FREE_MINUTES } from '../lib/constants';
import '../styles/dayCapacityBar.css';

/** Fields the bar reads; full task objects pass through untouched. */
type BarTask = {
    id?: number | string;
    complete?: boolean;
    estimatedMinutes?: number | null;
    timeTaken?: number | null;
};

type DayCapacityBarProps = {
    tasks: BarTask[];
};

/**
 * Day capacity bar: green = free capacity of the 3h budget, orange = pending
 * estimated work, turquoise = completed estimated work. Hidden when no task
 * on the day has an effective estimate.
 */
function DayCapacityBar({ tasks }: DayCapacityBarProps) {
    const { theme } = useUI();
    const segments = dayCapacitySegments(tasks);

    if (!segments) return null;

    const { free, pending, done, pctFree, pctPending, pctDone } = segments;
    const label =
        `${formatMinutes(free)} free · ${formatMinutes(pending)} pending · ` +
        `${formatMinutes(done)} done of a ${formatMinutes(DAY_FREE_MINUTES)} day`;

    return (
        <div
            className={`day-cap-bar ${theme}`}
            role="img"
            aria-label={label}
            title={label}
        >
            <div className="day-cap-seg day-cap-free" style={{ width: `${pctFree}%` }} />
            <div className="day-cap-seg day-cap-pending" style={{ width: `${pctPending}%` }} />
            <div className="day-cap-seg day-cap-done" style={{ width: `${pctDone}%` }} />
        </div>
    );
}

export default DayCapacityBar;
