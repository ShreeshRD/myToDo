import { proposals } from '../Scratchpad/ideas';

test('only three distinct ideas trigger a shared topic', () => {
    const pair = ['Garden soil', 'Garden tools'];
    expect(proposals(pair, []).some(x => x.topic)).toBe(false);
    expect(proposals([...pair, 'garden soil'], []).some(x => x.topic)).toBe(false);
    const result = proposals([...pair, 'Garden design', 'Call Home'], ['Home']);
    expect(result.map(x => x.topic)).toEqual(['Garden', 'Garden', 'Garden', undefined]);
    expect(result[3]).toMatchObject({category:'Home', task:true});
});

test('local model topics are counted separately from project choices', () => {
    const model = ['Travel','travel','Travel'].map(topic => ({topic, category:'Unknown',task:false}));
    const rows = proposals(['Flights','Hotels','Suitcase'], ['Office'], model);
    expect(rows.every(x => x.topic === 'Travel' && x.category === 'Miscellaneous')).toBe(true);
});
