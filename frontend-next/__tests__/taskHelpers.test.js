import {
    effectiveEstimateMinutes,
    formatMinutes,
    getRepeatDuration,
} from '../lib/taskHelpers';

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
