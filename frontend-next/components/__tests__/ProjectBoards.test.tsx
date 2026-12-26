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
const refreshTasks = jest.fn().mockResolvedValue(true);
const view = <ProjectBoards refreshTasks={refreshTasks}/>;

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
});

test('enable a project and create a ticket with estimate and checklist', async () => {

    (getBoards as jest.Mock).mockResolvedValueOnce([]).mockResolvedValue([board]);
    render(view);
    fireEvent.click(await screen.findByRole('button', {name: 'Manage boards'}));
    fireEvent.change(await screen.findByLabelText('Software project name'), { target: {value: 'Work'} });
    fireEvent.click(screen.getByText('Create board'));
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

test('restore an archive only into a project with no board', async () => {
    (getBoards as jest.Mock).mockResolvedValue([{...board, project: null, archivedName: 'Old', enabled: false}]);
    render(view);
    fireEvent.click(await screen.findByRole('button', {name: 'Manage boards'}));
    fireEvent.change(screen.getByLabelText('Software project name'), {target: {value: 'Work'}});
    fireEvent.click(screen.getByText('Restore as Work'));
    await waitFor(() => expect(configureBoard).toHaveBeenCalledWith('Work', true, 'b'));
    await waitFor(() => expect(screen.getByLabelText('Software project name').hasAttribute('disabled')).toBe(false));
});

test('refresh retry never repeats a committed board mutation', async () => {
    (getBoards as jest.Mock).mockResolvedValue([board]);
    (configureBoard as jest.Mock).mockClear();
    refreshTasks.mockResolvedValueOnce(false);
    render(view);
    fireEvent.click(await screen.findByRole('button', {name: 'Manage boards'}));
    fireEvent.click(screen.getByLabelText('Disable Work'));
    fireEvent.click(screen.getByLabelText('Close board manager'));
    fireEvent.click(await screen.findByText('Retry'));
    await waitFor(() => expect(screen.queryByText('Retry')).toBeNull());
    expect(configureBoard).toHaveBeenCalledTimes(1);
});

test('multiple in-progress cards share one timer without card controls', async () => {
    (getBoards as jest.Mock).mockResolvedValue([{...board, tickets: [{
        id: 't', version: 3, ticketNumber: 5, status: 'IN_PROGRESS', title: 'Build',
        timeTaken: 3600000, checklist: '[]', priority: 1
    }, {
        id: 'other', version: 2, ticketNumber: 6, status: 'IN_PROGRESS', title: 'Review code',
        timeTaken: 0, checklist: '[]', priority: 0
    }]}]);
    render(view);
    expect(await screen.findByText('1h 1m')).toBeTruthy();
    expect(screen.queryByLabelText('Status for Build')).toBeNull();
    expect(screen.queryByText('Pause')).toBeNull();
    expect(screen.getAllByLabelText('Timer running')).toHaveLength(1);
    fireEvent.click(screen.getByText('Review code'));
    fireEvent.click(screen.getByLabelText('Switch timer to this ticket'));
    fireEvent.click(screen.getByText('Save ticket'));
    await waitFor(() => expect(saveTicket).toHaveBeenCalledWith('b', expect.objectContaining({
        id: 'other', version: 2, status: 'IN_PROGRESS', resume: true
    })));
    await waitFor(() => expect(screen.queryByText('Save ticket')).toBeNull());
});

test('disabled boards stay out of the project picker and can be restored', async () => {
    (getBoards as jest.Mock).mockResolvedValueOnce([{...board, enabled: false}]).mockResolvedValue([board]);
    render(view);
    const picker = await screen.findByLabelText('Software project') as HTMLSelectElement;
    expect(picker.disabled).toBe(true);
    expect(picker.textContent).toBe('No software projects');
    expect(screen.getByText('No active boards')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: 'Manage boards'}));
    fireEvent.click(screen.getByLabelText('Restore Work'));
    await screen.findByText('+ New ticket');
    expect(picker.value).toBe('Work');
    expect(screen.queryByText('No active boards')).toBeNull();
});

test('todo cards omit ticket numbers and the Start button', async () => {
    (getBoards as jest.Mock).mockResolvedValue([{...board, tickets: [{
        id: 'todo', ticketNumber: 7, status: 'TODO', title: 'Review',
        timeTaken: 0, checklist: '[]', priority: 0
    }]}]);
    render(view);
    await screen.findByText('Review');
    expect(screen.queryByText(/#7/)).toBeNull();
    expect(screen.queryByRole('button', {name: 'Start'})).toBeNull();
});
