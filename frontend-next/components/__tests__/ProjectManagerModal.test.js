import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ProjectManagerModal from '../ProjectManagerModal';

test('rename validates duplicates and saves a trimmed name', async () => {
    const rename = jest.fn();
    render(<ProjectManagerModal isOpen theme="glass" projects={['Home', 'Work']} onRename={rename} />);
    fireEvent.click(screen.getByLabelText('Rename Home'));
    const input = screen.getByLabelText('Project name');
    fireEvent.change(input, {target: {value: 'Work'}});
    fireEvent.click(screen.getByText('Save'));
    expect(rename).not.toHaveBeenCalled();
    fireEvent.change(input, {target: {value: ' House '}});
    fireEvent.click(screen.getByText('Save'));
    expect(rename).toHaveBeenCalledWith('Home', 'House');
    await waitFor(() => expect(screen.queryByText('Save')).toBeNull());
});

test('deleting incomplete tasks requires explicit opt-in', () => {
    const remove = jest.fn();
    render(<ProjectManagerModal isOpen theme="glass" projects={['Home']} onDelete={remove} />);
    fireEvent.click(screen.getByLabelText('Delete Home'));
    expect(screen.getByLabelText('Also delete incomplete tasks').checked).toBe(false);
    fireEvent.click(screen.getByText('Delete'));
    expect(remove).toHaveBeenCalledWith('Home', false);
});
