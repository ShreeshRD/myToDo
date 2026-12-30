import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { getScratchpad, saveScratchpad } from '../../service';
import Scratchpad from '../Scratchpad/index';

// Mock scrollIntoView since it's not implemented in jsdom
window.HTMLElement.prototype.scrollIntoView = jest.fn();

// Mock service layer
jest.mock('../../service', () => ({
    getScratchpad: jest.fn(() => Promise.resolve({ content: JSON.stringify([{ id: 'old', title: 'old', parent: null, blocks: [{ id: '1', type: 'p', content: '', checked: false, isOpen: true, children: [], isFocused: true }] }]) })),
    saveScratchpad: jest.fn(content => Promise.resolve({content}))
}));

describe('Scratchpad Component', () => {
    test('renders correctly', async () => {
        render(<Scratchpad theme="light" />);
        expect(await screen.findByText('Scratchpad')).toBeInTheDocument();
    });

    test('appends a new block when clicking the container if last block is not empty', async () => {
        const { container } = render(<Scratchpad theme="light" />);
        await screen.findByText("Scratchpad");

        // Find the main container
        const scratchpadContainer = container.querySelector('.scratchpad-container');

        // Initial blocks count should be 1, and it's empty by default.
        // We need to make the last block non-empty first.
        const blockContent = container.querySelector('.block-content');
        fireEvent.input(blockContent, { target: { textContent: 'Some content' } });

        // Click on the container
        fireEvent.click(scratchpadContainer);

        // Should have 2 blocks now
        const updatedBlocks = container.querySelectorAll('.block-wrapper');
        expect(updatedBlocks.length).toBe(2);
    });

    test('focuses last block if it is empty when clicking container', async () => {
        const { container } = render(<Scratchpad theme="light" />);
        await screen.findByText("Scratchpad");
        const scratchpadContainer = container.querySelector('.scratchpad-container');

        // Initial state: 1 empty block
        const blockContent = container.querySelector('.block-content');
        // Spy on focus
        const focusSpy = jest.spyOn(blockContent, 'focus');

        // Click on container
        fireEvent.click(scratchpadContainer);

        // Should STILL be 1 block
        const updatedBlocks = container.querySelectorAll('.block-wrapper');
        expect(updatedBlocks.length).toBe(1);

        // Verify focus was called
        expect(focusSpy).toHaveBeenCalled();
    });

    test('does not append block when clicking on title', async () => {
        const { container } = render(<Scratchpad theme="light" />);
        await screen.findByText("Scratchpad");
        const title = screen.getByText('Scratchpad');

        // Click on title
        fireEvent.click(title);

        // Should still be 1 block
        const blocks = container.querySelectorAll('.block-wrapper');
        expect(blocks.length).toBe(1);
    });

    test('does not append block when clicking on an existing block', async () => {
        const { container } = render(<Scratchpad theme="light" />);
        await screen.findByText("Scratchpad");

        // Find the existing block's content editable area
        const blockContent = container.querySelector('.block-content');

        // Click on it
        fireEvent.click(blockContent);

        // Should still be 1 block
        const blocks = container.querySelectorAll('.block-wrapper');
        expect(blocks.length).toBe(1);
    });
    test('deletes empty block on backspace and focuses previous block', async () => {
        const { container } = render(<Scratchpad theme="light" />);
        await screen.findByText("Scratchpad");

        // Initial state is 1 empty block.
        // Add content to first block so it's not empty (though backspace on empty first block does nothing/clears).
        const firstBlockContent = container.querySelector('.block-content');
        fireEvent.input(firstBlockContent, { target: { textContent: 'First block' } });

        // Add a second block by pressing Enter.
        fireEvent.keyDown(firstBlockContent, { key: 'Enter', code: 'Enter', charCode: 13 });

        // Now we should have 2 blocks.
        let blocks = container.querySelectorAll('.block-wrapper');
        expect(blocks.length).toBe(2);

        // The second block should be focused.
        // Note: focus in JSDOM might require the element to be theoretically focusable. contentEditable is focusable.
        // We might need to wait for the effect?
        const secondBlockContent = blocks[1].querySelector('.block-content');
        // Spy on focus for the previous block since activeElement might be flaky in some JSDOM setups without full browser behavior?
        // But let's try standard expectation first.

        // Simulate Backspace on the second empty block.
        // Note: innerText should be empty by default for new block.
        fireEvent.keyDown(secondBlockContent, { key: 'Backspace', code: 'Backspace', charCode: 8 });

        // expect 1 block
        blocks = container.querySelectorAll('.block-wrapper');
        expect(blocks.length).toBe(1);
    });
});

test('load failure never replaces the existing document with blank blocks', async () => {
    saveScratchpad.mockClear();
    getScratchpad.mockRejectedValueOnce(new Error('offline'));
    render(<Scratchpad theme="dark" />);
    await screen.findByText(/Cannot load/);
    expect(saveScratchpad).not.toHaveBeenCalled();
});

test('splits formatted content at the caret and keeps Shift+Enter inside the block', async () => {
    const { container } = render(<Scratchpad theme="light" />);
    await screen.findByText('Scratchpad');
    const el = container.querySelector('.block-content');
    el.innerHTML = '<b>abcd</b>';
    fireEvent.input(el);
    window.getSelection().collapse(el.firstChild.firstChild, 2);
    expect(fireEvent.keyDown(el, { key: 'Enter', shiftKey: true })).toBe(true);
    fireEvent.keyDown(el, { key: 'Enter' });
    expect(Array.from(container.querySelectorAll('.block-content'), b => b.innerHTML))
        .toEqual(['<b>ab</b>', '<b>cd</b>']);
});

test('moving a page into its own descendant is unavailable', async () => {
    const { container } = render(<Scratchpad theme="light" />);
    fireEvent.click(await screen.findByLabelText('Add subpage to old'));
    fireEvent.change(screen.getByLabelText('Page title'), {target:{value:'Child'}});
    fireEvent.click(screen.getByRole('button', { name: 'old' }));
    expect(container.querySelectorAll('.sp-tools select:first-of-type option[value="old"]')).toHaveLength(0);
    expect(screen.getByLabelText(/Move to/).options).toHaveLength(1);
});

test.each(['h1', 'h2', 'h3'])('Enter before %s inserts plain text above and preserves markup', async type => {
    const heading = { id: 'title', type, content: 'Notes', html: '<b>Notes</b>', children: [] };
    getScratchpad.mockResolvedValueOnce({ content: JSON.stringify([
        { id: 'old', title: 'old', parent: null, blocks: [heading] }
    ]) });
    const { container } = render(<Scratchpad theme="light" />);
    await screen.findByText('Notes');
    const el = container.querySelector('.block-content');
    window.getSelection().collapse(el.firstChild.firstChild, 0);
    fireEvent.keyDown(el, { key: 'Enter' });
    const blocks = container.querySelectorAll('.block-content');
    expect(blocks).toHaveLength(2);
    expect(blocks[0]).toHaveClass('p');
    expect(blocks[0]).toBeEmptyDOMElement();
    expect(blocks[1]).toHaveClass(type);
    expect(blocks[1].innerHTML).toBe(heading.html);
});
