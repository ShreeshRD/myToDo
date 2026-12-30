import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import RecycleBin from '../RecycleBin';
import { listRecycledBoardItems, listRecycledTasks, restoreTask } from '../../service';

jest.mock('../../service', () => ({ listRecycledBoardItems: jest.fn(), listRecycledTasks: jest.fn(), restoreTask: jest.fn() }));
const list = listRecycledTasks as jest.Mock;
const restore = restoreTask as jest.Mock;
const deletedAt = Date.now();
const entry = {
    id: 12, name: 'Book tickets', taskDate: '2026-12-25', category: 'Travel',
    complete: true, deletedAt, expiresAt: deletedAt + 7 * 86400000,
};

beforeEach(() => {
    jest.resetAllMocks();
    (listRecycledBoardItems as jest.Mock).mockResolvedValue([]);
    list.mockResolvedValue([entry]);
    restore.mockResolvedValue(undefined);
});

test('restores the exact deletion and refreshes active lists', async () => {
    const refresh = jest.fn().mockResolvedValue(true);
    render(<RecycleBin refreshTasks={refresh} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Book tickets' }));
    expect(restore).toHaveBeenCalledWith(12, deletedAt);
    await screen.findByText('Your Recycle Bin is empty');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status').textContent).toContain('Restored');
});

test('ordinary tasks can be restored during a board outage', async () => {
    (listRecycledBoardItems as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    render(<RecycleBin refreshTasks={jest.fn().mockResolvedValue(true)} />);
    expect(await screen.findByText(/Could not load deleted board items/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name:'Restore Book tickets'}));
    await screen.findByText(/Restored/);
    expect(restore).toHaveBeenCalledWith(entry.id, entry.deletedAt);
});

test('keeps a failed restore available to retry', async () => {
    restore.mockRejectedValueOnce(new Error('offline'));
    render(<RecycleBin refreshTasks={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Book tickets' }));
    await screen.findByText(/Could not restore/);
    expect(screen.getByRole('button', { name: 'Restore Book tickets' })).toHaveProperty('disabled', false);
});

test('refreshes stale entries after another client restores a task', async () => {
    list.mockResolvedValueOnce([entry]).mockResolvedValue([]);
    restore.mockRejectedValueOnce({ response: { status: 410 } });
    const refresh = jest.fn().mockResolvedValue(true);
    render(<RecycleBin refreshTasks={refresh} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Book tickets' }));
    await screen.findByText('Your Recycle Bin is empty');
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(2);
});

test('does not report a failed load as an empty bin', async () => {
    list.mockRejectedValueOnce(new Error('offline'));
    render(<RecycleBin refreshTasks={jest.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Book tickets')).toBeTruthy());
});
