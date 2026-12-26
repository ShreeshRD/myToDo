import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import DoneTasks from '../DoneTasks';

test('daily completion count updates and the empty section disappears', () => {
    const section = tasks => (
        <DoneTasks tasks={tasks} total={3}>
            {name => <div key={name}>{name}</div>}
        </DoneTasks>
    );
    const { rerender } = render(section(['Laundry', 'Dishes']));
    const summary = screen.getByText('2/3').closest('summary');
    expect(summary.parentElement.open).toBe(false);
    fireEvent.click(summary);
    expect(summary.parentElement.open).toBe(true);
    rerender(section(['Laundry']));
    expect(summary).toHaveTextContent('Done 1/3');
    expect(screen.queryByText('Dishes')).toBeNull();
    rerender(section([]));
    expect(screen.queryByText('Done')).toBeNull();
});
