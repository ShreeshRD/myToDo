import React, { useRef, useEffect } from 'react';
import { MdDragIndicator, MdDeleteOutline, MdCheck, MdChevronRight } from "react-icons/md";
import { MENU_ITEMS } from './SlashMenu';


const PLACEHOLDERS = {
    p: "Type '/' for commands",
    h1: 'Heading 1',
    h2: 'Heading 2',
    h3: 'Heading 3',
    todo: 'To-do',
    toggle: 'Toggle',
};
// Rebuild only inline formatting. Never insert stored markup or attributes into the live DOM.
function inline(node) {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
    const tag = node.nodeName.toLowerCase();
    const out = ['b','strong','em','i','u','s','strike','br'].includes(tag)
        ? document.createElement(tag) : document.createDocumentFragment();
    for (const child of node.childNodes) {
        if (child.previousSibling && [child, child.previousSibling].some(n => /^(DIV|P|LI)$/.test(n.nodeName))) {
            out.append(document.createElement('br'));
        }
        out.append(inline(child));
    }
    return out;
}

export function snapshot(node) {
    const box = document.createElement('div');
    box.append(inline(node));
    const html = box.innerHTML;
    box.querySelectorAll('br').forEach(br => br.replaceWith('\n'));
    return { content: box.textContent.replace(/\u00a0/g, ' '), html };
}

export function splitAtCaret(element) {
    const selection = window.getSelection();
    if (!selection.rangeCount) return null;
    const range = selection.getRangeAt(0);
    if (!element.contains(range.commonAncestorContainer)) return null;
    const left = document.createRange();
    left.selectNodeContents(element);
    const right = left.cloneRange();
    left.setEnd(range.startContainer, range.startOffset);
    right.setStart(range.endContainer, range.endOffset);
    return [snapshot(left.cloneContents()), snapshot(right.cloneContents())];
}

// Utility to set cursor to end of contentEditable
const setCursorToEnd = (element) => {
    const range = document.createRange();
    const selection = window.getSelection();
    range.selectNodeContents(element);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
};

const Block = ({
    block,
    updateBlock,
    addBlock,
    deleteBlock,
    focusBlock,
    onKeyDown,
    theme,
    onDragStart,
    onDragOver,
    onDragEnd,
    onDrop,
    isDragging,
    dragOverId,
    dragOverPosition,
    selectedBlockIds,
    openSlashMenu,
    closeSlashMenu,
    navigateSlashMenu,
    handleSlashMenuSelect,
    slashMenu,
    setSlashQuery
}) => {

    const contentRef = useRef(null);

    // Sync content with state manually to preserve cursor position during typing
    useEffect(() => {
        const el = contentRef.current;
        if (!el) return;
        if (block.html != null) {
            if (snapshot(el).html !== block.html) {
                const template = document.createElement('template');
                template.innerHTML = block.html;
                el.replaceChildren(inline(template.content));
            }
        } else if (el.innerText !== block.content) {
            el.innerText = block.content;
        }
    }, [block.content, block.html, block.type]);

    // Auto-focus if this block is meant to be focused
    useEffect(() => {
        if (block.isFocused && contentRef.current) {
            contentRef.current.focus();
            if (block.cursorAtStart) {
                window.getSelection().collapse(contentRef.current, 0);
            } else if (block.cursorAtEnd) {
                setCursorToEnd(contentRef.current);
            }
        }
    }, [block.isFocused, block.focusTrigger, block.cursorAtEnd]);

    const handleInput = (e) => {
        const value = snapshot(e.currentTarget);
        const text = value.content;

        // Close slash menu if the slash is removed
        if (slashMenu.isOpen && slashMenu.blockId === block.id) {
            if (!text.includes('/')) {
                closeSlashMenu();
            } else {
                // Extract text after the LAST slash
                const lastSlashIndex = text.lastIndexOf('/');
                const query = text.slice(lastSlashIndex + 1);
                setSlashQuery(query);
            }
        }

        // Avoid update if text is same to prevent cursor jumping
        if (text !== block.content || value.html !== block.html) {
            const commandExecuted = updateBlock(block.id, value);
            if (commandExecuted) {
                closeSlashMenu();
            }
        }
    };

    const handleLocalKeyDown = (e) => {
        if (slashMenu.isOpen && slashMenu.blockId === block.id) {
            const lowerQuery = slashMenu.query?.toLowerCase() || '';
            const filteredItems = MENU_ITEMS.filter(item =>
                item.label.toLowerCase().includes(lowerQuery) ||
                item.shortcut.toLowerCase().includes(lowerQuery)
            );

            if (filteredItems.length && e.key === 'ArrowDown') {
                e.preventDefault();
                navigateSlashMenu(1, filteredItems.length);
                return;
            }
            if (filteredItems.length && e.key === 'ArrowUp') {
                e.preventDefault();
                navigateSlashMenu(-1, filteredItems.length);
                return;
            }
            if (e.key === 'Enter' && filteredItems.length && !e.shiftKey) {
                e.preventDefault();
                if (filteredItems.length > 0) {
                    const selectedType = filteredItems[slashMenu.selectedIndex].id;
                    handleSlashMenuSelect(selectedType);
                }
                return;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                closeSlashMenu();
                return;
            }
        }

        if (e.key === '/' && !block.content && !block.children?.length) {
            const container = e.currentTarget.closest('.scratchpad-container');
            // Increased delay slightly to ensures caret position and selection is fully captured
            setTimeout(() => {
                const selection = window.getSelection();
                if (selection.rangeCount > 0 && container) {
                    const range = selection.getRangeAt(0);
                    const rect = range.getBoundingClientRect();
                    const containerRect = container.getBoundingClientRect();

                    // Guard against invalid rects
                    if (rect.width === 0 && rect.height === 0) return;

                    openSlashMenu(block.id, {
                        x: rect.left - containerRect.left + container.scrollLeft,
                        y: rect.bottom - containerRect.top + container.scrollTop
                    });
                }
            }, 0);
        }


        onKeyDown(e, block);
    };


    const handleDragStart = (e) => {
        e.stopPropagation();
        onDragStart(e, block.id);
    };

    const handleDragOver = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        const position = e.clientY < midpoint ? 'before' : 'after';
        onDragOver(e, block.id, position);
    };

    const handleDrop = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const rect = e.currentTarget.getBoundingClientRect();
        const midpoint = rect.top + rect.height / 2;
        const position = e.clientY < midpoint ? 'before' : 'after';
        onDrop(e, block.id, position);
    };

    const handleDragEnd = (e) => {
        onDragEnd(e);
    };

    const isDragOverBefore = dragOverId === block.id && dragOverPosition === 'before';
    const isDragOverAfter = dragOverId === block.id && dragOverPosition === 'after';
    const isSelected = selectedBlockIds.includes(block.id);

    // Robust empty check
    const isEmpty = !block.content || block.content.trim() === '';
    const placeholderText = PLACEHOLDERS[block.type] || "List item...";

    return (
        <div
            className={`block-wrapper ${block.type} ${theme} ${isDragging ? 'dragging' : ''} ${isDragOverBefore ? 'drag-over-before' : ''} ${isDragOverAfter ? 'drag-over-after' : ''} ${isSelected ? 'selected' : ''}`}
            data-block-id={block.id}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
        >
            <div className="block-content-row">
                <div className="block-controls">
                    <span
                        className="delete-icon"
                        onClick={() => deleteBlock(block.id)}
                        title="Delete block"
                    >
                        <MdDeleteOutline />
                    </span>
                    <span
                        className="drag-handle"
                        draggable
                        onDragStart={handleDragStart}
                        onDragEnd={handleDragEnd}
                        title="Drag to reorder"
                    >
                        <MdDragIndicator />
                    </span>
                </div>

                {block.type === 'toggle' && (
                    <span
                        className={`toggle-icon ${block.isOpen ? 'open' : ''}`}
                        contentEditable={false}
                        onClick={() => updateBlock(block.id, { isOpen: !block.isOpen })}
                        role="button"
                        aria-label={block.isOpen ? 'Collapse' : 'Expand'}
                        aria-expanded={!!block.isOpen}
                    >
                        <MdChevronRight />
                    </span>
                )}

                {block.type === 'todo' && (
                    <span
                        className="todo-icon"
                        contentEditable={false}
                        onClick={() => updateBlock(block.id, { checked: !block.checked })}
                        role="checkbox"
                        aria-checked={!!block.checked}
                    >
                        <span className={`todo-checkbox ${block.checked ? 'checked' : ''}`}>
                            <MdCheck />
                        </span>
                    </span>
                )}

                <div
                    ref={contentRef}
                    id={`block-${block.id}`}
                    className={`block-content ${block.type} ${block.checked ? 'checked' : ''} ${isEmpty ? 'is-empty' : ''}`}
                    contentEditable
                    suppressContentEditableWarning
                    onInput={handleInput}
                    onPaste={e => {
                        e.preventDefault();
                        document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
                    }}
                    onKeyDown={handleLocalKeyDown}
                    placeholder={placeholderText}
                />
            </div>

            {block.type === 'toggle' && block.isOpen && block.children && block.children.length > 0 && (
                <div className="block-children">
                    {block.children.map(child => (
                        <Block
                            key={child.id}
                            block={child}
                            updateBlock={updateBlock}
                            addBlock={addBlock}
                            deleteBlock={deleteBlock}
                            focusBlock={focusBlock}
                            onKeyDown={onKeyDown}
                            theme={theme}
                            onDragStart={onDragStart}
                            onDragOver={onDragOver}
                            onDragEnd={onDragEnd}
                            onDrop={onDrop}
                            isDragging={isDragging}
                            dragOverId={dragOverId}
                            dragOverPosition={dragOverPosition}
                            selectedBlockIds={selectedBlockIds}
                            openSlashMenu={openSlashMenu}
                            closeSlashMenu={closeSlashMenu}
                            navigateSlashMenu={navigateSlashMenu}
                            handleSlashMenuSelect={handleSlashMenuSelect}
                            slashMenu={slashMenu}
                        />
                    ))}
                </div>
            )}
        </div>
    );
};

export default Block;
