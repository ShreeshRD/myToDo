'use client'

import React, { useState } from 'react';
import { useStopwatch } from '../contexts/StopwatchContext';
import { useUI } from '../contexts/UIContext';
import { FaPause, FaChevronDown, FaChevronUp } from 'react-icons/fa';
import '../styles/StopwatchPanel.css';

export const formatTime = ms => {
    const seconds = Math.floor(ms / 1000);
    const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
    if (seconds >= 3600) parts.unshift(Math.floor(seconds / 3600));
    return parts.map(n => String(n).padStart(2, '0')).join(':');
};

export default function StopwatchPanel() {
    const { active, elapsed, pause } = useStopwatch();
    const { theme } = useUI();
    const [small, setSmall] = useState(false);
    if (!active) return null;
    const time = formatTime(active.previousMs + elapsed);
    return (
        <div className={`stopwatch-panel ${theme} ${small ? 'minimized' : ''}`}>
            <button type="button" className="stopwatch-header" aria-expanded={!small}
                style={{border: 0, background: 'transparent'}} onClick={() => setSmall(!small)}>
                {small ? time : 'In progress'} {small ? <FaChevronUp /> : <FaChevronDown />}
            </button>
            {!small && <div className="stopwatch-item">
                <span className="stopwatch-task-name" title={active.name}>{active.name}</span>
                <div className="stopwatch-controls">
                    <span className="stopwatch-time">{time}</span>
                    <button className="stopwatch-btn" aria-label="Pause timer" onClick={pause}><FaPause /></button>
                </div>
            </div>}
        </div>
    );
}
