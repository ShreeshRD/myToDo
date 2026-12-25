import CopyTask from './CopyTask';
import React, { useEffect, useRef } from 'react';
import '../styles/CustomContextMenu.css';

const CustomContextMenu = ({ x, y, visible, onClose, onMarkInProgress, onToggleLongTerm, task, onEdit, onTimeMe, onPush }) => {
    const menuRef = useRef(null);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (menuRef.current && !menuRef.current.contains(event.target)) {
                onClose();
            }
        };

        if (visible) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('scroll', handleClickOutside, true); // Close on scroll
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('scroll', handleClickOutside, true);
        };
    }, [visible, onClose]);

    if (!visible) return null;

    // Adjust position if menu goes off screen (basic implementation)
    const style = {
        top: Math.max(4, Math.min(y, window.innerHeight - 252)),
        left: Math.max(4, Math.min(x, window.innerWidth - 162)),
    };

    return (
        <div ref={menuRef} className="custom-context-menu" style={style}>
            <CopyTask key={task.id} id={task.id} menu onClose={onClose} />
            {!task.complete && <>
            <div className="menu-item" onClick={onMarkInProgress}>
                {task.inProgress ? 'Unmark In Progress' : 'Mark In Progress'}
            </div>
            <div className="menu-item" onClick={onToggleLongTerm}>
                {task.longTerm ? 'Mark Short Term' : 'Mark Long Term'}
            </div>
            <div className="menu-item" onClick={onTimeMe}>
                Time me
            </div>
            {onPush && (
                <div className="menu-item" onClick={onPush}>
                    Push…
                </div>
            )}
            </>}
            <div className="menu-item" onClick={onEdit}>
                Edit
            </div>
        </div>
    );
};

export default CustomContextMenu;
