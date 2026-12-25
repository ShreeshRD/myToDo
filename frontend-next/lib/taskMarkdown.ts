import { effectiveEstimateMinutes, formatMinutes } from './taskHelpers';
import { formatTimeTaken } from './dateHelpers';

type Task = {
    id: number; name: string; category?: string; complete?: boolean; inProgress?: boolean;
    taskDate?: string; assignedTime?: string; createdAt?: string; completedAt?: string;
    estimatedMinutes?: number; timeTaken?: number; priority?: number; longTerm?: boolean;
    repeatType?: string; repeatDuration?: number; pushCount?: number; pushedFromId?: number;
    chainRootId?: number; goalId?: number; skillId?: number; practiceOccurrenceId?: number;
    roadmapOrder?: number; dayOrder?: number; description?: string;
};
type Activity = { createdAt: string; type: string; detail?: string; fromDate?: string; toDate?: string };

export function taskMarkdown(t: Task, checklist: {title: string; done: boolean}[], events: Activity[]) {
    const estimate = effectiveEstimateMinutes(t);
    const fields = [
        ['Task', '#' + t.id], ['Project', t.category || 'None'],
        ['Status', t.complete ? 'Completed' : t.inProgress ? 'In progress' : 'Open'],
        ['Scheduled', t.taskDate || 'Unscheduled'], ['Time', t.assignedTime],
        ['Created', t.createdAt], ['Completed', t.completedAt],
        ['Estimate', estimate == null ? null : formatMinutes(estimate)],
        ['Time spent', t.timeTaken && t.timeTaken > 0 ? formatTimeTaken(t.timeTaken) : null],
        ['Priority', t.priority], ['Type', t.longTerm ? 'Long-term' : 'Short-term'],
        ['Repeat', t.repeatType?.replaceAll('_', ' ')], ['Repeat interval', t.repeatDuration || null],
        ['Pushed', t.pushCount], ['Pushed from', t.pushedFromId], ['Chain root', t.chainRootId],
        ['Goal', t.goalId], ['Skill', t.skillId], ['Practice occurrence', t.practiceOccurrenceId],
        ['Roadmap order', t.roadmapOrder], ['Day order', t.dayOrder]
    ];
    const lines = ['# ' + t.name, ''];
    for (const [name, value] of fields) {
        if (value != null && value !== '') lines.push('- ' + name + ': ' + value);
    }
    if (t.description) lines.push('', '## Description', '', t.description);
    lines.push('', '## Checklist', '');
    if (!checklist.length) lines.push('No checklist items.');
    for (const row of checklist) lines.push((row.done ? '- [x] ' : '- [ ] ') + row.title.replace(/\n/g, '\n      '));
    if (events.length) lines.push('', '## Activity', '');
    for (const event of events) {
        const dates = event.fromDate || event.toDate ? [event.fromDate || '—', event.toDate || '—'].join(' → ') : '';
        lines.push('- ' + [event.createdAt, event.type, event.detail, dates].filter(Boolean).join(' · '));
    }
    return lines.join('\n');
}
