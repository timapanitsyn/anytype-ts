import { describe, expect, it } from 'vitest';
import { moveGroupValues, dayKey, parseWeekTarget, weekTarget } from './week';

describe('weekly calendar drag targets', () => {
	const scope = 'root:block:view:date:assignee';
	const day = { y: 2026, m: 12, d: 31 };

	it('identifies the same date for empty and occupied lane cells', () => {
		const empty = parseWeekTarget(scope, weekTarget(scope, day, 'person', '', 'sub-1'));
		const occupied = parseWeekTarget(scope, weekTarget(scope, day, 'person', 'object', 'sub-2'));
		expect(empty).toEqual({ day, lane: 'person', record: '', subscriptionId: 'sub-1' });
		expect(occupied).toEqual({ day, lane: 'person', record: 'object', subscriptionId: 'sub-2' });
		expect(dayKey(occupied.day)).toBe('2026-12-31');
	});

	it('rejects targets belonging to different calendars or malformed targets', () => {
		expect(parseWeekTarget('other', weekTarget(scope, day))).toBeNull();
		expect(parseWeekTarget(scope, 'empty-2026-12-31')).toBeNull();
		expect(parseWeekTarget(scope, '%ZZ')).toBeNull();
	});
});

describe('weekly calendar group reassignment', () => {
	it('replaces or clears a single-valued property', () => {
		expect(moveGroupValues(['a'], 'a', 'b', true)).toEqual(['b']);
		expect(moveGroupValues(['a'], 'a', '', true)).toEqual([]);
	});

	it('preserves other values and avoids duplicating an existing target', () => {
		expect(moveGroupValues(['a', 'b'], 'a', 'c', false)).toEqual(['b', 'c']);
		expect(moveGroupValues(['a', 'b'], 'a', 'b', false)).toEqual(['b']);
	});

	it('only permits Unassigned after removal of the final multi-value', () => {
		expect(moveGroupValues(['a'], 'a', '', false)).toEqual([]);
		expect(moveGroupValues(['a', 'b'], 'a', '', false)).toBeNull();
	});

	it('honours group maximum count and supports assignment from Unassigned', () => {
		expect(moveGroupValues([], '', 'b', false, 1)).toEqual(['b']);
		expect(moveGroupValues(['a'], '', 'b', false, 1)).toBeNull();
	});
});
