import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProjectBoards from '../ProjectBoards';
import { configureBoard, getBoards, saveTicket } from '../../service';

const mockSync = jest.fn();
jest.mock('../../service', () => ({ getBoards: jest.fn(), configureBoard: jest.fn(), saveTicket: jest.fn() }));
jest.mock('../../contexts/StopwatchContext', () => ({
    useStopwatch: () => ({ active: { id: 'session', ticketId: 't' }, elapsed: 60000, sync: mockSync })
}));

const board = { id: 'b', project: 'Work', enabled: true, tickets: [] };
const refreshTasks = jest.fn();
const view = <ProjectBoards projects={['Work']} refreshTasks={refreshTasks}/>;

test('enable a project and create a ticket with estimate and checklist', async () => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    (getBoards as jest.Mock).mockResolvedValueOnce([]).mockResolvedValue([board]);
    render(view);
    fireEvent.click(await screen.findByText('Enable board'));
    expect(configureBoard).toHaveBeenCalledWith('Work', true);
    fireEvent.click(await screen.findByText('+ New ticket'));
    for (const [label,value] of [['Title','Deploy'],['Estimated hours','2'],['Minutes','15'],['New subtask','Review']]) {
        fireEvent.change(screen.getByLabelText(label), { target: {value} });
    }
    fireEvent.click(screen.getByText('Save ticket'));
    await waitFor(() => expect(saveTicket).toHaveBeenCalledWith('b', expect.objectContaining({
        title: 'Deploy', estimatedMinutes: 135, status: 'TODO', checklist: [{title: 'Review', done: false}]
    })));
    await waitFor(() => expect(screen.queryByText('Save ticket')).toBeNull());
});

test('running card includes live elapsed time and pauses with its current version', async () => {
    (getBoards as jest.Mock).mockResolvedValue([{...board, tickets: [{
        id: 't', version: 3, ticketNumber: 5, status: 'IN_PROGRESS', title: 'Build',
        timeTaken: 3600000, checklist: '[]', priority: 1
    }]}]);
    render(view);
    expect(await screen.findByText('1h 1m')).toBeTruthy();
    fireEvent.click(screen.getByText('Pause'));
    await waitFor(() => expect(saveTicket).toHaveBeenCalledWith('b', expect.objectContaining({
        id: 't', version: 3, status: 'PAUSED', checklist: []
    })));
    await waitFor(() => expect(screen.getByText('Pause').hasAttribute('disabled')).toBe(false));
});
