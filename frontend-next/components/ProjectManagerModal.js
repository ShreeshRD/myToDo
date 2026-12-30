'use client'

import React, { useState, useEffect, useRef } from 'react';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { projectColor } from '../lib/projectColors';
import EditIcon from '@mui/icons-material/EditOutlined';
import '../styles/projectManagerModal.scss';

const ProjectManagerModal = ({
    isOpen,
    onClose,
    projects,
    onRename,
    onReorder,
    onDelete,
    theme
}) => {
    const [localProjects, setLocalProjects] = useState([]);
    const [deleteConfirm, setDeleteConfirm] = useState(null);
    const [deleteIncomplete, setDeleteIncomplete] = useState(false);
    const [draggedIndex, setDraggedIndex] = useState(null);
    const [editing, setEditing] = useState(null);
    const [draft, setDraft] = useState('');
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState('');
    const modalRef = useRef(null);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setLocalProjects([...projects]);
    }, [projects, isOpen]);

    useEffect(() => {
        const handleClickOutside = (e) => {
            if (modalRef.current && !modalRef.current.contains(e.target)) {
                if (saving) return;
                if (editing !== null) {
                    setEditing(null);
                } else if (deleteConfirm) {
                    setDeleteConfirm(null);
                    setDeleteIncomplete(false);
                } else {
                    onClose();
                }
            }
        };

        const handleEscape = (e) => {
            if (e.key === 'Escape') {
                if (saving) return;
                if (editing !== null) {
                    setEditing(null);
                } else if (deleteConfirm) {
                    setDeleteConfirm(null);
                    setDeleteIncomplete(false);
                } else {
                    onClose();
                }
            }
        };

        if (isOpen) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('keydown', handleEscape);
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleEscape);
        };
    }, [isOpen, onClose, deleteConfirm, editing, saving]);

    if (!isOpen) return null;

    const handleDragStart = (index) => {
        setDraggedIndex(index);
    };

    const handleDragOver = (e, index) => {
        e.preventDefault();
        if (draggedIndex === null || draggedIndex === index) return;

        const newProjects = [...localProjects];
        const [draggedItem] = newProjects.splice(draggedIndex, 1);
        newProjects.splice(index, 0, draggedItem);
        setLocalProjects(newProjects);
        setDraggedIndex(index);
    };

    const handleDragEnd = () => {
        if (draggedIndex !== null) {
            onReorder(localProjects);
        }
        setDraggedIndex(null);
    };

    const handleDeleteClick = (projectName) => {
        setDeleteConfirm(projectName);
        setDeleteIncomplete(false);
    };

    const confirmDelete = () => {
        if (deleteConfirm) {
            onDelete(deleteConfirm, deleteIncomplete);
            setDeleteConfirm(null);
            setDeleteIncomplete(false);
        }
    };

    const cancelDelete = () => {
        setDeleteConfirm(null);
        setDeleteIncomplete(false);
    };

    const submitRename = async (event) => {
        event.preventDefault();
        const name = draft.trim();
        if (!name || saving) return;
        if (name === editing) return setEditing(null);
        if (name === 'None' || projects.includes(name)) return setError('Choose a different project name.');
        setSaving(true);
        try {
            await onRename(editing, name);
            setEditing(null);
        } catch {
            setError('Could not rename this project. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className={`pm-overlay ${theme}`}>
            <div className="pm-modal" ref={modalRef} role="dialog" aria-modal="true" aria-label="Manage projects">
                {editing !== null ? (
                    <form className="pm-confirm-popup" onSubmit={submitRename}>
                        <h3>Rename project</h3>
                        <input className="pm-input" aria-label="Project name" autoFocus onFocus={e => e.target.select()}
                            value={draft} disabled={saving} onChange={e => { setDraft(e.target.value); setError(''); }} />
                        {error && <p role="alert">{error}</p>}
                        <div className="pm-confirm-actions">
                            <button type="button" className="pm-btn pm-btn-cancel" disabled={saving} onClick={() => setEditing(null)}>Cancel</button>
                            <button className="pm-btn pm-save" disabled={saving || !draft.trim()}>Save</button>
                        </div>
                    </form>
                ) : !deleteConfirm ? <>
                <div className="pm-header">
                    <h2>Manage Projects</h2>
                    <button aria-label="Close" className="pm-close-btn" onClick={onClose}>
                        <CloseIcon />
                    </button>
                </div>

                <div className="pm-content">
                    {localProjects.length === 0 ? (
                        <div className="pm-empty">No projects yet</div>
                    ) : (
                        <ul className="pm-project-list">
                            {localProjects.map((project, index) => (
                                <li
                                    key={project}
                                    className={`pm-project-item${draggedIndex === index ? ' dragging' : ''}`}
                                    draggable
                                    onDragStart={() => handleDragStart(index)}
                                    onDragOver={(e) => handleDragOver(e, index)}
                                    onDragEnd={handleDragEnd}
                                >
                                    <div className="pm-project-left">
                                        <DragIndicatorIcon className="pm-drag-handle" />
                                        <span className="pm-project-dot" style={{ '--dot': projectColor(project) }} />
                                        <span className="pm-project-name">{project}</span>
                                    </div>
                                    <button className="pm-edit" title="Rename project" aria-label={`Rename ${project}`}
                                        onClick={() => { setEditing(project); setDraft(project); setError(''); }}>
                                        <EditIcon />
                                    </button>
                                    <button
                                        aria-label={`Delete ${project}`}
                                        className="pm-delete-btn"
                                        onClick={() => handleDeleteClick(project)}
                                        title="Delete project"
                                    >
                                        <DeleteIcon />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                {localProjects.length > 1 && (
                    <div className="pm-footer">Drag to reorder</div>
                )}
                </> : (
                        <div className="pm-confirm-popup">
                            <h3>Delete &quot;{deleteConfirm}&quot;?</h3>
                            <p>Completed tasks keep their project history. Incomplete tasks become unassigned unless you delete them below.</p>

                            <label className="pm-checkbox-label">
                                <input
                                    type="checkbox"
                                    checked={deleteIncomplete}
                                    onChange={(e) => setDeleteIncomplete(e.target.checked)}
                                />
                                <span>Also delete incomplete tasks</span>
                            </label>
                            {deleteIncomplete && <p>You can restore these tasks from the Recycle Bin for 7 days. The project itself won’t be restored.</p>}

                            <div className="pm-confirm-actions">
                                <button autoFocus className="pm-btn pm-btn-cancel" onClick={cancelDelete}>
                                    Cancel
                                </button>
                                <button className="pm-btn pm-btn-delete" onClick={confirmDelete}>
                                    Delete
                                </button>
                            </div>
                        </div>
                )}
            </div>
        </div>
    );
};

export default ProjectManagerModal;
