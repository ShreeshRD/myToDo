import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProjectBoards from '../ProjectBoards';
import { recycleBoardItem, popOutSubtask, addBoardTickets, configureBoard, getBoards, saveTicket } from '../../service';

const mockSync = jest.fn();
jest.mock('../../service', () => ({ recycleBoardItem: jest.fn(), popOutSubtask: jest.fn(), addBoardTickets: jest.fn(), getBoards: jest.fn(), configureBoard: jest.fn(), saveTicket: jest.fn() }));
jest.mock('../../contexts/StopwatchContext', () => ({
    useStopwatch: () => ({ active: { id: 'session', ticketId: 't' }, elapsed: 60000, sync: mockSync })
}));

const board = { id: 'b', project: 'Work', enabled: true, tickets: [] };
const refreshTasks = jest.fn().mockResolvedValue(true);
const view = <ProjectBoards refreshTasks={refreshTasks}/>;

test('shows the last three moves in order and combines daily totals across boards', async () => {
    const today = new Intl.DateTimeFormat('sv-SE', {timeZone: 'Asia/Kolkata'}).format(new Date());
    const tickets = [200, 400, 300, 100, null].map((lastDoneAt, i) => ({
        id: String(i), title: 'Card ' + i, ticketNumber: i + 1, status: 'DONE', checklist: '[]',
        timeTaken: 0, lastDoneAt
    }));
    (getBoards as jest.Mock).mockResolvedValue([
        {...board, tickets: [...tickets,{id:'sub',title:'Follow up',parentId:'3',status:'TODO',checklist:'[]',timeTaken:0}], doneCounts: {[today]: 4}},
        {...board, id: 'other', project: 'Other', enabled: false, doneCounts: {[today]: 2}}
    ]);
    render(view);
    const cards = await screen.findAllByRole('button', {name: /^Card /});
    expect(cards.map(c => c.querySelector(".pb-title")?.textContent)).toEqual(['Card 1', 'Card 2', 'Card 0']);
    fireEvent.click(screen.getByLabelText('Older done tickets'));
    fireEvent.click(screen.getByLabelText('Expand subtasks for Card 3'));
    expect(screen.getByLabelText('Status for Follow up')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Newer done tickets'));
    expect(screen.queryByText('Follow up')).toBeNull();
    expect(screen.getByTitle(today + ': 6 points completed across all boards').className).toContain('intensity-5');
});

beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function () { this.open = true; };
    HTMLDialogElement.prototype.close = function () { this.open = false; };
});

test('collapsed panels survive remount independently for each board', async () => {
    (getBoards as jest.Mock).mockResolvedValue([board, {...board, id:'other', project:'Other'}]);
    const first = render(view);
    fireEvent.click(await screen.findByLabelText('Collapse Backlog'));
    first.unmount();
    render(view);
    expect(await screen.findByLabelText('Expand Backlog')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Software project'), {target:{value:'Other'}});
    expect(screen.getByLabelText('Collapse Backlog')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Software project'), {target:{value:'Work'}});
    fireEvent.click(screen.getByLabelText('Expand Backlog'));
    expect(localStorage.getItem('board-collapsed:b')).toBe('[]');
});

test('collapse a panel and bulk insert nonempty lines at its top', async () => {
    (getBoards as jest.Mock).mockResolvedValue([board]);
    render(view);
    fireEvent.click(await screen.findByLabelText('Collapse Backlog'));
    expect(screen.queryByLabelText('Bulk add to Backlog')).toBeNull();
    fireEvent.click(screen.getByLabelText('Expand Backlog'));
    fireEvent.click(screen.getByLabelText('Bulk add to Backlog'));
    fireEvent.change(screen.getByLabelText('One item per line'), {target:{value:' Alpha \n\nBeta\n'}});
    fireEvent.change(screen.getByLabelText('Location'), {target:{value:'TOP'}});
    fireEvent.click(screen.getByText('Add 2 items'));
    await waitFor(() => expect(addBoardTickets).toHaveBeenCalledWith('b','BACKLOG','TOP',['Alpha','Beta']));
    await waitFor(() => expect(screen.queryByLabelText('One item per line')).toBeNull());
});

test('expanded cards show points and can pop out a saved subtask', async () => {
    (getBoards as jest.Mock).mockResolvedValue([{...board, tickets:[{
        id:'p', version:2, title:'Parent', status:'TODO', timeTaken:0, ticketNumber:1, priority:1,
        checklist:JSON.stringify([{title:'Write docs',done:false,points:2}])
    }]}]);
    render(view);
    fireEvent.click(await screen.findByLabelText('Expand subtasks for Parent'));
    expect(screen.getByLabelText('Parent').firstElementChild?.textContent).toBe('Parent');
    expect(screen.getByText('Low').closest('.pb-row')?.textContent).toContain('2 points');
    expect((screen.getByLabelText('Points for Write docs') as HTMLSelectElement).value).toBe('2');
    const pop = screen.getByLabelText('Pop out Write docs');
    expect(pop.textContent).toBe('');
    fireEvent.click(pop);
    await waitFor(() => expect(popOutSubtask).toHaveBeenCalledWith('b','p',2,0));
    await waitFor(() => expect(screen.getByLabelText('Parent').hasAttribute('disabled')).toBe(false));
});

test('drop on a card groups without moving to its column, and a lane drop detaches', async () => {
    const parent = {id:'p', version:1, title:'Main', status:'TODO', timeTaken:0, ticketNumber:1, checklist:'[]'};
    const child = {...parent,id:'c',title:'Child',ticketNumber:2,status:'PAUSED'};
    const list = jest.fn().mockReturnValue([{...board,tickets:[parent,child]}]);
    (getBoards as jest.Mock).mockImplementation(async () => list());
    (saveTicket as jest.Mock).mockClear();
    render(view);
    const source = await screen.findByRole('button',{name:'Child'});
    const target = screen.getByRole('button',{name:'Main'});
    const dataTransfer = {setData: jest.fn()};
    fireEvent.dragStart(source,{dataTransfer});
    fireEvent.dragOver(target,{dataTransfer});
    expect(target.closest('article')?.classList.contains('pb-drop')).toBe(true);
    list.mockReturnValue([{...board,tickets:[parent,{...child,parentId:'p'}]}]);
    fireEvent.drop(target,{dataTransfer});
    await screen.findByLabelText('Status for Child');
    const nested = screen.getByRole('button',{name:'Child'});
    expect(saveTicket).toHaveBeenCalledTimes(1);
    expect(saveTicket).toHaveBeenCalledWith('b',expect.objectContaining({id:'c',parentId:'p',status:'PAUSED'}));
    fireEvent.dragStart(nested,{dataTransfer});
    fireEvent.drop(target,{dataTransfer});
    expect(saveTicket).toHaveBeenCalledTimes(1);
    fireEvent.dragStart(nested,{dataTransfer});
    fireEvent.drop(screen.getByRole('region',{name:'Backlog'}),{dataTransfer});
    await waitFor(() => expect(saveTicket).toHaveBeenLastCalledWith('b',expect.objectContaining({id:'c',parentId:null,status:'BACKLOG'})));
    (getBoards as jest.Mock).mockReset();
});

test('parent totals include checklist and linked points without adding the parent estimate', async () => {
    const parent = {id:'p',version:1,title:'Parent',status:'TODO',timeTaken:0,ticketNumber:1,estimatedMinutes:60,
        checklist:JSON.stringify([{title:'Docs',points:2,done:true}])};
    (getBoards as jest.Mock).mockResolvedValue([{...board,tickets:[parent,
        {...parent,id:'c',parentId:'p',ticketNumber:2,title:'Code',checklist:'[]'}]}]);
    render(view);
    fireEvent.click(await screen.findByText('5 points'));
    expect(screen.getByLabelText('Subtask total')).toBeTruthy();
    expect(screen.queryByLabelText('Points')).toBeNull();
    expect(screen.getByRole('checkbox',{name:'Code'})).toBeTruthy();
});

test('grouped tickets appear under their parent and can change status independently', async () => {
    const parent = {id:'p',version:1,title:'Parent',status:'TODO',timeTaken:0,ticketNumber:1,checklist:'[]'};
    (getBoards as jest.Mock).mockResolvedValue([{...board,tickets:[parent,
        {...parent,id:'c',parentId:'p',ticketNumber:2,title:'Child',status:'PAUSED'}]}]);
    render(view);
    fireEvent.click(await screen.findByLabelText('Expand subtasks for Parent'));
    expect(screen.getByText('1 point')).toBeTruthy();
    expect((screen.getByLabelText('Points for Child') as HTMLSelectElement).value).toBe('1');
    expect(screen.getByLabelText('Status for Child')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Complete Child'));
    await waitFor(() => expect(saveTicket).toHaveBeenCalledWith('b',expect.objectContaining({id:'c',parentId:'p',status:'DONE'})));
    await waitFor(() => expect(screen.getByLabelText('Parent').hasAttribute('disabled')).toBe(false));
});

test('delete a saved subtask without losing pending ticket changes', async () => {
    const ticket = {id:'p',version:1,title:'Parent',status:'TODO',timeTaken:0,ticketNumber:1,
        checklist:JSON.stringify([{title:'Draft',points:2,done:false}])};
    (getBoards as jest.Mock).mockResolvedValue([{...board,tickets:[ticket]}]);
    (recycleBoardItem as jest.Mock).mockResolvedValue({...ticket,version:2,checklist:'[]'});
    render(view);
    fireEvent.click(await screen.findByText('Parent'));
    fireEvent.change(screen.getByLabelText('Title'), {target:{value:'Changed'}});
    fireEvent.click(screen.getByLabelText('Delete Draft'));
    await waitFor(() => expect(screen.queryByLabelText('Delete Draft')).toBeNull());
    expect(recycleBoardItem).toHaveBeenCalledWith('b','p',1,0);
    fireEvent.click(screen.getByText('Save ticket'));
    await waitFor(() => expect(saveTicket).toHaveBeenCalledWith('b',expect.objectContaining({
        title:'Changed',version:2,checklist:[]
    })));
});

test('enable a project and create a ticket with estimate and checklist', async () => {

    (getBoards as jest.Mock).mockResolvedValueOnce([]).mockResolvedValue([board]);
    render(view);
    fireEvent.click(await screen.findByRole('button', {name: 'Manage boards'}));
    fireEvent.change(await screen.findByLabelText('Software project name'), { target: {value: 'Work'} });
    fireEvent.click(screen.getByText('Create board'));
    expect(configureBoard).toHaveBeenCalledWith('Work', true);
    fireEvent.click(await screen.findByRole('button', {name: 'Add item to Todo'}));
    expect(screen.queryByLabelText('Status')).toBeNull();
    expect(screen.queryByLabelText('Parent ticket')).toBeNull();
    expect((screen.getByLabelText('Points') as HTMLSelectElement).value).toBe('10');
    expect((screen.getByLabelText('Points for new subtask') as HTMLSelectElement).value).toBe('1');
    for (const [label,value] of [['Title','Deploy'],['Points','30'],['New subtask','Review'],['Points for new subtask','3']]) {
        fireEvent.change(screen.getByLabelText(label), { target: {value} });
    }
    fireEvent.click(screen.getByText('Save ticket'));
    await waitFor(() => expect(saveTicket).toHaveBeenCalledWith('b', expect.objectContaining({
        title: 'Deploy', priority: 1, estimatedMinutes: 30, status: 'TODO', checklist: [{title: 'Review', done: false, points: 3}]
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
    fireEvent.click(screen.getByText('Review code').closest('button')!);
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
    await screen.findByRole('button', {name: 'Add item to Todo'});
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
