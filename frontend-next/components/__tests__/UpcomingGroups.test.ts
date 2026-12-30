import { upcomingRows, upcomingMove } from '../../lib/upcomingGroups';
import { taskMarkdown } from '../../lib/taskMarkdown';

const date = '2026-12-25';
const tomorrow = '2026-12-26';
const tasks = [1,2,3,4].map(id => ({id, taskDate: date, upcomingGroup: id === 2 ? null : 'a'}));
const rows = upcomingRows(tasks);
const columns = {[date]:rows, [tomorrow]:[]};
const drag = (index: number, extra: object) => upcomingMove({draggableId:rows[index].id, source:{droppableId:date,index}, ...extra},columns);

test('members stay contiguous and retain their own task controls', () => {
    expect(rows.map(r => r.id)).toEqual(['group-a','1','3','4','2']);
    expect(rows.filter(r => 'last' in r && r.last)).toHaveLength(1);
    expect(upcomingRows(tasks.filter(t => t.id !== 1)).map(r => r.id)).toEqual(['2','group-a','3','4']);
});

test('card center joins, card edges reorder and the handle moves the group', () => {
    expect(drag(4,{combine:{droppableId:date,draggableId:'3'}})).toMatchObject({join:3,whole:false});
    expect(drag(4,{destination:{droppableId:date,index:0}})).toMatchObject({join:null,before:1});
    expect(drag(0,{destination:{droppableId:tomorrow,index:0}})).toMatchObject({whole:true,group:'a',date:tomorrow});
    expect(drag(2,{destination:{droppableId:tomorrow,index:0}})).toMatchObject({whole:false,join:null,date:tomorrow});
    expect(drag(2,{reason:'CANCEL'})).toBeUndefined();
});

test('keyboard reorders keep membership and whole moves identify the open members', () => {
    expect(drag(1,{mode:'SNAP',destination:{droppableId:date,index:2}})?.reorder).toBe(true);
    expect(drag(0,{destination:{droppableId:tomorrow,index:0}})?.members).toEqual([1,3,4]);
});

test('overdue joins never change dates', () => {
    const overdue = upcomingRows([{id:1,taskDate:date},{id:2,taskDate:tomorrow}]);
    expect(upcomingMove({source:{droppableId:'Overdue',index:0},draggableId:'1',
        combine:{droppableId:'Overdue',draggableId:'2'}},{Overdue:overdue})).toBeUndefined();
});

test('copy includes notes, activity, original order and checklist states', () => {
    const task = {id:7,name:'Trip',description:'Maps and tickets',taskDate:date,category:'Home',timeTaken:9000000};
    const result = taskMarkdown(task,[{title:'Tickets',done:true},{title:'Maps',done:false}],[{type:'CREATED',createdAt:date}]);
    expect(result).toContain('# Trip');
    expect(result).toContain('Time spent: 2h 30m');
    expect(result).toContain('Maps and tickets');
    expect(result).toContain('- [x] Tickets\n- [ ] Maps');
    expect(result).toContain(date + ' · CREATED');
    expect(taskMarkdown(task,[],[])).toContain('No checklist items.');
});
