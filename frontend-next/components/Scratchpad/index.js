'use client';

import React, { useRef, useState, useCallback } from 'react';
import '../../styles/scratchpad.scss';
import { FiChevronDown, FiPlus, FiFileText, FiBold, FiItalic, FiUnderline } from 'react-icons/fi';
import { MdStrikethroughS } from 'react-icons/md';
import Block, { splitAtCaret } from './Block';
import SlashMenu, { MENU_ITEMS } from './SlashMenu';
import { blank, useScratchpadData } from './hooks/useScratchpadData';
import { useScratchpadSelection } from './hooks/useScratchpadSelection';
import { useScratchpadDnD } from './hooks/useScratchpadDnD';
import { useScratchpadOperations } from './hooks/useScratchpadOperations';
import { useScratchpadSlashMenu } from './hooks/useScratchpadSlashMenu';


import IdeaDump from './IdeaDump';

function Scratchpad({ theme, refreshTasks, projects = [] }) {
    const { pages, setPages, status, flush, approve } = useScratchpadData();
    const [active, select] = useState('old');
    const [closed, collapse] = useState({});
    const setBlocks = useCallback(change => setPages(list => list.map(p => p.id === active
        ? { ...p, blocks: typeof change === 'function' ? change(p.blocks) : change } : p)), [active, setPages]);
    if (!pages) return <div role="status">{status}</div>;
    const page = pages.find(p => p.id === active);
    const edit = patch => setPages(list => list.map(p => p.id === active ? { ...p, ...patch } : p));
    function create(parent) {
        const id = crypto.randomUUID();
        setPages(list => [...list, { id, parent, title: 'Untitled', blocks: [blank()] }]);
        collapse({ ...closed, [parent]: false });
        select(id);
    }
    function canMoveTo(candidate) {
        for (let p = candidate; p; p = pages.find(x => x.id === p.parent)) {
            if (p.id === active) return false;
        }
        return true;
    }
    function openIdeas() {
        if (!pages.some(p => p.id === 'ideas')) {
            setPages(list => [...list, { id: 'ideas', title: 'Idea Dump', parent: null, blocks: [blank()] }]);
        }
        select('ideas');
    }
    function tree(parent) {
        return pages.filter(p => p.parent === parent).map(p => (
            <div key={p.id}>
                <div className="sp-row" aria-current={active === p.id ? 'page' : undefined}>
                    <button aria-label={'Expand or collapse ' + p.title} aria-expanded={!closed[p.id]}
                        disabled={!pages.some(child => child.parent === p.id)}
                        onClick={() => collapse({ ...closed, [p.id]: !closed[p.id] })}>{pages.some(child => child.parent === p.id)
                            ? <FiChevronDown className="sp-chevron" aria-hidden />
                            : <FiFileText aria-hidden />}</button>
                    <button onClick={() => select(p.id)}>{p.title || 'Untitled'}</button>
                    <button aria-label={'Add subpage to ' + p.title} onClick={() => create(p.id)}><FiPlus aria-hidden /></button>
                </div>
                {!closed[p.id] && <div className="sp-children">{tree(p.id)}</div>}
            </div>
        ));
    }
    return <section className={'sp-shell ' + theme}>
        <nav inert={status === "Moving…"} aria-label="Scratchpad pages">
            <strong>Scratchpad</strong>
            <button onClick={() => create(null)} className="sp-new"><FiPlus aria-hidden /> New page</button>
            {!pages.some(p => p.id === 'ideas') && <button onClick={openIdeas}>Idea Dump</button>}
            {tree(null)}
        </nav>
        <div className="sp-main">
            <div className="sp-tools" inert={status === "Moving…"}>
                <label>Move to <span className="sp-select"><select disabled={active === "ideas"} value={page.parent || ''} onChange={e => {
                    const parent = e.target.value || null;
                    edit({ parent });
                    collapse({ ...closed, [parent]: false });
                }}>
                    <option value="">Top level</option>
                    {pages.filter(canMoveTo).map(p => <option key={p.id} value={p.id}>{p.title || 'Untitled'}</option>)}
                </select><FiChevronDown aria-hidden /></span></label>
                <span className="sp-select"><select aria-label="Change block type" value="" onChange={event => {
                    const editor = event.target.closest('.sp-main').querySelector('.scratchpad-container');
                    const id = editor.dataset.focusedBlock;
                    const type = event.target.value;
                    if (!id || !type) return;
                    const change = list => list.map(b => {
                        if (b.id === id) return b.children?.length && type !== 'toggle' ? b : { ...b, type };
                        return b.children?.length ? { ...b, children: change(b.children) } : b;
                    });
                    setBlocks(change);
                    document.getElementById('block-' + id)?.focus();
                }}>
                    <option value="" disabled>Turn into…</option>
                    <option value="p">Text</option>
                    {MENU_ITEMS.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
                </select><FiChevronDown aria-hidden /></span>
                {Object.entries({bold: FiBold, italic: FiItalic, underline: FiUnderline, strikeThrough: MdStrikethroughS})
                    .map(([cmd, Icon]) => <button key={cmd} title={cmd} aria-label={cmd} onMouseDown={e => e.preventDefault()} onClick={() => {
                        const selection = window.getSelection();
                        const block = selection?.anchorNode?.parentElement?.closest('.sp-main .block-content');
                        if (block) {
                            const range = selection.getRangeAt(0).cloneRange();
                            block.focus();
                            selection.removeAllRanges();
                            selection.addRange(range);
                        }
                        if (document.activeElement?.closest('.sp-main .block-content')) document.execCommand(cmd);
                    }}><Icon aria-hidden /></button>)}
                <button disabled={!status.startsWith('Unsaved')} onClick={flush}>{status}</button>
            </div>
            {active === 'ideas' && <IdeaDump blocks={page.blocks} projects={projects} status={status}
                approve={async choices => {
                    await approve(choices);
                    collapse({ ...closed, ideas: false });
                    if (choices.some(c => c.task)) refreshTasks?.().catch(console.error);
                }} />}
            <div className="sp-document" inert={status === 'Moving…'}>
            <Editor key={active} fixedTitle={active === 'ideas'} theme={theme} blocks={page.blocks} setBlocks={setBlocks}
                title={page.title} rename={title => edit({ title })} />
            </div>
        </div>
    </section>;
}

function Editor({ fixedTitle, theme, blocks, setBlocks, title, rename }) {
    const ignoreClickRef = useRef(false);
    const isDragInteractionRef = useRef(false);

    // Data Hook


    // Selection Hook
    const {
        selectedBlockIds,
        setSelectedBlockIds,
        selectionBox,
        handleMouseDown
    } = useScratchpadSelection(ignoreClickRef, isDragInteractionRef);

    // DnD Hook
    const {
        draggedBlockId,
        dragOverId,
        dragOverPosition,
        handleDragStart,
        handleDragOver,
        handleDragEnd,
        handleDrop
    } = useScratchpadDnD(setBlocks);

    // Operations Hook
    const {
        updateBlock,
        addBlock,
        deleteBlock,
        deleteBlocks,
        focusBlock,
        convertToType,
        copySelectionToClipboard,
        appendBlock
    } = useScratchpadOperations(blocks, setBlocks, setSelectedBlockIds, selectedBlockIds);

    // Slash Menu Hook
    const {
        slashMenu,
        openSlashMenu,
        closeSlashMenu,
        handleSlashMenuSelect,
        navigateSlashMenu,
        setSlashQuery
    } = useScratchpadSlashMenu(convertToType);


    const handleContainerClick = (e) => {
        if (ignoreClickRef.current) {
            ignoreClickRef.current = false;
            return;
        }

        if (selectedBlockIds.length > 0) {
            const isBlockClick = e.target.closest('.block-wrapper') || e.target.closest('.block-controls');
            if (!isBlockClick) {
                setSelectedBlockIds([]);
            }
        }

        if (slashMenu.isOpen) {
            closeSlashMenu();
        }


        if (e.target.closest('.slash-menu') || e.target.closest('.block-wrapper') || e.target.closest('.scratchpad-title')) {
            return;
        }

        const lastBlock = blocks[blocks.length - 1];
        if (lastBlock && lastBlock.content === '' && (!lastBlock.children || lastBlock.children.length === 0)) {
            focusBlock(lastBlock.id);
        } else {
            appendBlock();
        }
    };

    const findPreviousBlock = (id, list) => {
        let prev = null;
        let found = null;
        const traverse = (nodes) => {
            for (const node of nodes) {
                if (found) return;
                if (node.id === id) {
                    found = prev;
                    return;
                }
                prev = node;
                if (node.children && node.children.length > 0 && node.isOpen) {
                    traverse(node.children);
                }
            }
        };
        traverse(list);
        return found;
    };

    const handleContainerKeyDown = (e) => {
        if (selectedBlockIds.length > 0) {
            if (e.key === 'Backspace' || e.key === 'Delete') {
                e.preventDefault();
                deleteBlocks(selectedBlockIds);
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 'c') {
                e.preventDefault();
                copySelectionToClipboard();
                return;
            }
        }
    };

    const handleKeyDown = (e, block) => {
        const currentContent = e.target.innerText?.replace(/\u00A0/g, ' ').trim() || '';

        if (selectedBlockIds.length > 0 && selectedBlockIds.includes(block.id)) {
            if (e.key === 'Backspace' || e.key === 'Delete' || ((e.ctrlKey || e.metaKey) && e.key === 'c')) {
                handleContainerKeyDown(e);
                return;
            }
        }

        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            if (e.shiftKey) return;
            e.preventDefault();
            closeSlashMenu();
            const parts = splitAtCaret(e.currentTarget);
            if (parts && /^h[123]$/.test(block.type) && !parts[0].content && window.getSelection().isCollapsed) {
                addBlock(block.id, 'p', {}, true);
                return;
            }
            if (parts) updateBlock(block.id, { ...parts[0], isFocused: false });
            addBlock(block.id, block.type === 'todo' ? 'todo' : 'p', parts?.[1]);
            return;
        }
        if (block.children?.length) return;
        if (e.key === 'Backspace' && currentContent === '') {
            if (block.type === 'todo' || block.type === 'toggle' || block.type.startsWith('h')) {
                e.preventDefault();
                convertToType(block.id, 'p');
            } else {
                e.preventDefault();
                const prev = findPreviousBlock(block.id, blocks);
                if (prev) {
                    focusBlock(prev.id, { cursorAtEnd: true });
                    deleteBlock(block.id);
                }
            }
        }
    };

    return (
        <div
            className={`scratchpad-container ${theme}`}
            onFocus={event => {
                const wrapper = event.target.closest('.block-wrapper');
                event.currentTarget.dataset.focusedBlock = wrapper?.dataset.blockId || '';
            }}
            onClick={handleContainerClick}
            onMouseDown={handleMouseDown}
            onKeyDown={handleContainerKeyDown}
            tabIndex="0"
        >
            {selectionBox && (
                <div
                    className="selection-box"
                    style={{
                        left: selectionBox.left,
                        top: selectionBox.top,
                        width: selectionBox.width,
                        height: selectionBox.height
                    }}
                />
            )}

            <input className="scratchpad-title" aria-label="Page title" placeholder="Untitled"
                readOnly={fixedTitle} value={title} onChange={e => rename(e.target.value)} onMouseDown={e => e.stopPropagation()}
                onKeyDown={e => e.stopPropagation()} />
            <div className="scratchpad-editor">
                {blocks.map(block => (
                    <Block
                        key={block.id}
                        block={block}
                        updateBlock={updateBlock}
                        addBlock={addBlock}
                        deleteBlock={deleteBlock}
                        focusBlock={focusBlock}
                        onKeyDown={handleKeyDown}
                        theme={theme}
                        onDragStart={handleDragStart}
                        onDragOver={handleDragOver}
                        onDragEnd={handleDragEnd}
                        onDrop={handleDrop}
                        isDragging={draggedBlockId === block.id}
                        dragOverId={dragOverId}
                        dragOverPosition={dragOverPosition}
                        selectedBlockIds={selectedBlockIds}
                        openSlashMenu={openSlashMenu}
                        closeSlashMenu={closeSlashMenu}
                        navigateSlashMenu={navigateSlashMenu}
                        handleSlashMenuSelect={handleSlashMenuSelect}
                        slashMenu={slashMenu}
                        setSlashQuery={setSlashQuery}
                    />

                ))}
            </div>
            <SlashMenu
                position={slashMenu.position}
                selectedIndex={slashMenu.selectedIndex}
                query={slashMenu.query}
                onSelect={handleSlashMenuSelect}
            />
        </div>

    );
}

export default Scratchpad;
