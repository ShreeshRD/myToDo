import {
    effectiveEstimateMinutes,
    formatMinutes,
    dayCapacitySegments,
    getRepeatDuration,
} from '../lib/taskHelpers';
import { DAY_FREE_MINUTES } from '../lib/constants';
import { formatTimeTaken } from '../lib/dateHelpers';

describe('recorded time', () => {
    it.each([
        [0, '0s'],
        [350, '1s'],
        [59999, '59s'],
        [60000, '1m'],
        [3599999, '59m'],
        [3600000, '1h'],
        [9059999, '2h 30m'],
        [90060000, '25h 1m'],
    ] as const)('formats %i milliseconds as %s', (ms, expected) => {
        expect(formatTimeTaken(ms)).toBe(expected);
    });
});

describe('effectiveEstimateMinutes', () => {
    it('prefers the explicit estimate over tracked time', () => {
        expect(effectiveEstimateMinutes({ estimatedMinutes: 60, timeTaken: 900000 })).toBe(60);
    });

    it('falls back to timeTaken (ms) when no explicit estimate is set', () => {
        expect(effectiveEstimateMinutes({ timeTaken: 900000 })).toBe(15);
    });

    it('rounds tracked time up to the next minute', () => {
        expect(effectiveEstimateMinutes({ timeTaken: 1 })).toBe(1);
        expect(effectiveEstimateMinutes({ timeTaken: 60001 })).toBe(2);
    });

    it('treats zero / null / undefined estimates as not estimated', () => {
        expect(effectiveEstimateMinutes({ estimatedMinutes: 0 })).toBeNull();
        expect(effectiveEstimateMinutes({ estimatedMinutes: null, timeTaken: 0 })).toBeNull();
        expect(effectiveEstimateMinutes({})).toBeNull();
        // @ts-expect-error Exercise defensive handling of invalid runtime input.
        expect(effectiveEstimateMinutes(null)).toBeNull();
    });

    it('ignores tracked time when the explicit estimate is set to zero (cleared)', () => {
        // After a clear, estimatedMinutes may be 0 — fallback still applies.
        expect(effectiveEstimateMinutes({ estimatedMinutes: 0, timeTaken: 600000 })).toBe(10);
    });

    it('handles string values from optimistic updates', () => {
        expect(effectiveEstimateMinutes({ estimatedMinutes: '45' })).toBe(45);
    });
});

describe('formatMinutes', () => {
    it('formats hours and minutes', () => {
        expect(formatMinutes(80)).toBe('1h 20m');
    });

    it('formats minutes only', () => {
        expect(formatMinutes(45)).toBe('45m');
    });

    it('formats exact hours without minutes', () => {
        expect(formatMinutes(60)).toBe('1h');
        expect(formatMinutes(180)).toBe('3h');
    });

    it('returns 0m for zero, negative and non-numeric input', () => {
        expect(formatMinutes(0)).toBe('0m');
        expect(formatMinutes(-5)).toBe('0m');
        // @ts-expect-error Exercise defensive handling of invalid runtime input.
        expect(formatMinutes('abc')).toBe('0m');
    });
});

describe('getRepeatDuration (existing behaviour)', () => {
    it('returns 0 for NONE, mask for weekdays, parses plain durations', () => {
        expect(getRepeatDuration('NONE', '5', 84)).toBe(0);
        expect(getRepeatDuration('SPECIFIC_WEEKDAYS', '', 84)).toBe(84);
        expect(getRepeatDuration('EVERY_X_DAYS', '5', 1)).toBe(5);
        expect(getRepeatDuration('EVERY_X_DAYS', '', 1)).toBe(1);
    });
});

function requireSegments(tasks: object[]) {
    const result = dayCapacitySegments(tasks);
    if (!result) throw new Error('Expected a visible capacity bar');
    return result;
}

describe('dayCapacitySegments', () => {
    it('returns null when the day has no estimated tasks', () => {
        expect(dayCapacitySegments([])).toBeNull();
        expect(dayCapacitySegments([{ name: 'a' }, { estimatedMinutes: 0 }])).toBeNull();
        // @ts-expect-error Exercise defensive handling of invalid runtime input.
        expect(dayCapacitySegments(null)).toBeNull();
    });

    it('splits free / pending / done within the 3h budget', () => {
        const segments = requireSegments([
            { id: 1, estimatedMinutes: 30, complete: false },
            { id: 2, estimatedMinutes: 45, complete: false },
            { id: 3, estimatedMinutes: 15, complete: true },
        ]);
        expect(segments.pending).toBe(75);
        expect(segments.done).toBe(15);
        expect(segments.total).toBe(90);
        expect(segments.free).toBe(DAY_FREE_MINUTES - 90);
        expect(segments.scale).toBe(DAY_FREE_MINUTES);
        expect(segments.pctFree).toBeCloseTo((90 / 180) * 100);
        expect(segments.pctPending).toBeCloseTo((75 / 180) * 100);
        expect(segments.pctDone).toBeCloseTo((15 / 180) * 100);
        expect(segments.pctFree + segments.pctPending + segments.pctDone).toBeCloseTo(100);
    });

    it('has zero pending width when everything is complete', () => {
        const segments = requireSegments([
            { estimatedMinutes: 60, complete: true },
            { estimatedMinutes: 30, complete: true },
        ]);
        expect(segments.pending).toBe(0);
        expect(segments.pctPending).toBe(0);
        expect(segments.done).toBe(90);
        expect(segments.free).toBe(90);
        expect(segments.pctFree + segments.pctDone).toBeCloseTo(100);
    });

    it('drops green to zero when the day overflows the budget', () => {
        const segments = requireSegments([
            { estimatedMinutes: 200, complete: false },
            { estimatedMinutes: 40, complete: true },
        ]);
        expect(segments.total).toBe(240);
        expect(segments.free).toBe(0);
        expect(segments.pctFree).toBe(0);
        expect(segments.scale).toBe(240);
        // Pending + done fill the whole bar at real-minute proportions.
        expect(segments.pctPending + segments.pctDone).toBeCloseTo(100);
        expect(segments.pctPending).toBeCloseTo((200 / 240) * 100);
    });

    it('ignores unestimated tasks in the mix', () => {
        const segments = requireSegments([
            { id: 1, estimatedMinutes: 30, complete: false },
            { id: 2, name: 'no estimate' },
            { id: 3, timeTaken: 0 },
            { id: 4, estimatedMinutes: 0, complete: false }, // cleared explicit
            { id: 5, estimatedMinutes: 20, complete: false },
        ]);
        expect(segments.pending).toBe(50);
        expect(segments.total).toBe(50);
    });

    it('uses the timeTaken fallback for effective minutes', () => {
        const segments = requireSegments([
            { estimatedMinutes: null, timeTaken: 900000, complete: false }, // 15m
            { estimatedMinutes: 60, timeTaken: 900000, complete: true }, // explicit wins
        ]);
        expect(segments.pending).toBe(15);
        expect(segments.done).toBe(60);
    });
});
