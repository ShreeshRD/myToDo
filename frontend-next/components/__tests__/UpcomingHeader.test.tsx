import React from 'react';
import {fireEvent, render, screen, waitFor} from '@testing-library/react';
import dayjs from 'dayjs';
import Upcoming from '../Upcoming';
import {moveUpcoming} from '../../service';

const mockStart = dayjs();
const mockDate = mockStart.format('YYYY-MM-DD');
const mockTomorrow = dayjs().add(1, 'day').format('YYYY-MM-DD');
jest.mock('../../contexts/TaskContext', () => ({
    useTasks: () => ({
        startDate: mockStart, overdueTasks: {overdue: []}, completedTasks: {},
        taskDays: {[mockDate]: [1,2].map(id => ({id, taskDate:mockDate, dayOrder:id}))},
        fetchTasks: async () => true
    })
}));
jest.mock('../../service', () => ({moveUpcoming: jest.fn()}));
jest.mock('@hello-pangea/dnd', () => ({
    DragDropContext: ({children, onDragStart, onDragEnd}: {
        children: React.ReactNode, onDragStart: (event: object) => void, onDragEnd: (event: object) => void
    }) => {
        const drag = {mode:'FLUID', draggableId:'2', source:{droppableId:mockDate,index:1}};
        return <>{children}
            <button onClick={() => onDragStart(drag)}>Lift</button>
            <button onClick={() => onDragEnd({...drag, reason:'DROP', destination:null})}>Drop</button>
        </>;
    }
}));
jest.mock('../ToDoDay', () => function MockDay({date,rows}: {date:string, rows:{id:string}[]}) {
    return (
    <div data-upcoming-date={date}>
        <div className="task_items">
            {rows.map(({id}: {id:string}) => <div key={id} data-column={date} data-upcoming-row={id}/>)}
        </div>
    </div>
    );
});

test.each([[30, 10, mockDate, 1], [30, 59, mockDate, 1], [130, 20, mockTomorrow, null]] as const)(
    'drop at (%i, %i) inserts first even without a library destination',
    async (clientX, clientY, date, before) => {
        jest.clearAllMocks();
        const {container} = render(<Upcoming/>);
        fireEvent.click(await screen.findByText('Lift'));
        container.querySelectorAll('[data-upcoming-date]').forEach((column,i) => {
            const rect = (top:number) => new DOMRect(i*100,top,100,200);
            column.getBoundingClientRect = () => rect(0);
            column.querySelector('.task_items')!.getBoundingClientRect = () => rect(50);
            column.querySelectorAll<HTMLElement>('[data-upcoming-row]').forEach((row,j) => {
                row.style.translate = '0px 0px';
                row.getBoundingClientRect = () => rect(60+j*50);
            });
        });
        fireEvent.mouseMove(window, {clientX,clientY});
        fireEvent.click(screen.getByText('Drop'));
        await waitFor(() => expect(moveUpcoming).toHaveBeenCalledWith(expect.objectContaining({
            id:2, date, before, join:null
        })));
    }
);
