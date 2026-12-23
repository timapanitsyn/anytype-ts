import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import UtilDate from 'Lib/util/date';
import { NO_DATE_DAY, parseWeekTarget, weekTarget } from './week';
import { getWeekDragPreview, readWeekDrag, sameWeekDrag, weekDragIdsMatch, weekDropDate, weekDropLinks } from './weekDrag';

const scope = 'root:block:view:date:person:week';
const first = { y: 2026, m: 12, d: 21 };
const second = { y: 2026, m: 12, d: 22 };
const t1 = UtilDate.timestamp(first.y, first.m, first.d, 9, 15, 20);
const t2 = UtilDate.timestamp(second.y, second.m, second.d, 17, 30, 42);
const target = (record: string, lane: string, day = first, subId = 'dated') => weekTarget(scope, day, lane, record, subId);

beforeEach(() => {
	vi.stubGlobal('U', { Date: UtilDate });
	vi.stubGlobal('S', { Record: { getRecordIds: vi.fn((subId: string) => subId == 'dated' ? [ 'one', 'two' ] : subId == 'undated' ? [ 'three' ] : []) } });
});
afterEach(() => vi.unstubAllGlobals());

describe('weekly multi-card drag', () => {
	it('moves each dated record to the destination with its own local time and clears dates with null', () => {
		const day = { y: 2027, m: 1, d: 2 };
		expect(weekDropDate(t1, day)).toBe(UtilDate.timestamp(day.y, day.m, day.d, 9, 15, 20));
		expect(weekDropDate(t2, day)).toBe(UtilDate.timestamp(day.y, day.m, day.d, 17, 30, 42));
		expect(weekDropDate(t1, first)).toBe(t1);
		expect(weekDropDate(t1, NO_DATE_DAY)).toBeNull();
		expect(weekDropDate(null, NO_DATE_DAY)).toBeNull();
		expect(weekDropDate(null, day)).toBe(UtilDate.timestamp(day.y, day.m, day.d, 0, 0, 0));
	});

	it('groups two selected appearances of the same object and handles different dates and No date subscriptions', () => {
		const selected = [ target('one', 'a'), target('one', 'b'), target('one', 'b'), target('two', 'c', second), target('three', '', NO_DATE_DAY, 'undated') ];
		const records = readWeekDrag(scope, selected, it => {
			if (it.record == 'one') return { date: t1, values: [ 'a', 'b' ] };
			if (it.record == 'two') return { date: t2, values: [ 'c' ] };
			return { date: null, values: [] };
		});
		expect(records.map(it => it.id)).toEqual([ 'one', 'two', 'three' ]);
		expect(records[0].targets.map(it => it.lane)).toEqual([ 'a', 'b' ]);
		expect(S.Record.getRecordIds).toHaveBeenCalledTimes(2);
		expect(weekDragIdsMatch(records, [ 'one', 'two', 'three' ])).toBe(true);
		expect(weekDragIdsMatch(records, [ 'one', 'three' ])).toBe(false);
	});

	it('uses the grabbed DOM node and the first captured appearance of other selected records for the preview', () => {
		const grabbedNode = {} as HTMLElement;
		const otherNode = {} as HTMLElement;
		const get = vi.fn(() => otherNode);
		vi.stubGlobal('U', { Date: UtilDate, Dom: { get } });
		const selected = [ target('one', 'a'), target('two', 'b', second), target('two', 'c', second) ];
		const records = readWeekDrag(scope, selected, it => it.record == 'one' ? { date: t1, values: [ 'a' ] } : { date: t2, values: [ 'b', 'c' ] });
		const preview = getWeekDragPreview(scope, records, 'one', grabbedNode);
		expect(preview.getNode()).toBe(grabbedNode);
		expect(preview.getRecordNode('one')).toBe(grabbedNode);
		expect(get).not.toHaveBeenCalled();
		expect(preview.getRecordNode('two')).toBe(otherNode);
		expect(get).toHaveBeenCalledExactlyOnceWith(`record-${target('two', 'b', second)}`);
		expect(preview.getRecordNode('unknown')).toBeUndefined();
	});

	it('rejects stale dates, inaccessible records, a different week or missing subscription', () => {
		const selected = [ target('one', 'a'), target('two', 'a', second) ];
		expect(readWeekDrag(scope, selected, it => ({ date: t1, values: [ 'a' ] }))).toBeNull();
		expect(readWeekDrag(scope, selected, it => it.record == 'one' ? { date: t1, values: [ 'a' ] } : null)).toBeNull();
		expect(readWeekDrag('other-week', selected, () => ({ date: t1, values: [ 'a' ] }))).toBeNull();
		expect(readWeekDrag(scope, [ target('missing', 'a', first, 'dated') ], () => ({ date: t1, values: [ 'a' ] }))).toBeNull();
		expect(readWeekDrag(scope, [ target('one', 'a', first, '') ], () => ({ date: t1, values: [ 'a' ] }))).toBeNull();
	});

	it('detects changed relation values and time between drag start and selection of a menu action', () => {
		const selected = [ target('one', 'a') ];
		const values = [ 'a', 'b' ];
		const captured = readWeekDrag(scope, selected, () => ({ date: t1, values }));
		const same = readWeekDrag(scope, selected, () => ({ date: t1, values: [ 'b', 'a' ] }));
		expect(sameWeekDrag(captured, same)).toBe(true);
		values.push('c');
		expect(sameWeekDrag(captured, readWeekDrag(scope, selected, () => ({ date: t1, values })))).toBe(false);
		expect(sameWeekDrag(captured, readWeekDrag(scope, selected, () => ({ date: t1 + 1, values: [ 'a', 'b' ] })))).toBe(false);
	});
});

describe('week grouped multi-card actions', () => {
	const grabbed = parseWeekTarget(scope, target('one', 'a'));
	const other = parseWeekTarget(scope, target('two', 'b'));
	const firstRecord = { id: 'one', date: t1, values: [ 'a', 'b' ], targets: [ grabbed, parseWeekTarget(scope, target('one', 'b')) ] };
	const ambiguous = { id: 'two', date: t1, values: [ 'a', 'b' ], targets: [ other, parseWeekTarget(scope, target('two', 'a')) ] };

	it('replaces only the grabbed lane and preserves the other selected lane of the grabbed object', () => {
		expect(weekDropLinks(firstRecord, 'c', 'move', 0, grabbed)).toEqual([ 'b', 'c' ]);
		expect(weekDropLinks(firstRecord, 'b', 'move', 0, grabbed)).toEqual([ 'b' ]);
		expect(weekDropLinks(firstRecord, '', 'move', 0, grabbed)).toBeNull();
	});

	it('permits Add for ambiguous non-grabbed objects, or keeps their values if already in the selected destination lane', () => {
		expect(weekDropLinks(ambiguous, 'c', 'move', 0, grabbed)).toBeNull();
		expect(weekDropLinks(ambiguous, 'a', 'move', 0, grabbed)).toEqual([ 'a', 'b' ]);
		expect(weekDropLinks(ambiguous, 'c', 'add', 0, grabbed)).toEqual([ 'a', 'b', 'c' ]);
		expect(weekDropLinks(firstRecord, 'b', 'add', 0, grabbed)).toEqual([ 'a', 'b' ]);
		expect(weekDropLinks(ambiguous, 'c', 'add', 2, grabbed)).toBeNull();
	});

	it('moves records with unambiguous lanes and assigns previously unassigned records for either action', () => {
		const record = { id: 'two', date: t1, values: [ 'b', 'x' ], targets: [ other ] };
		const unassigned = { id: 'three', date: null, values: [], targets: [ parseWeekTarget(scope, target('three', '', NO_DATE_DAY, 'undated')) ] };
		expect(weekDropLinks(record, 'c', 'move', 0, grabbed)).toEqual([ 'x', 'c' ]);
		expect(weekDropLinks(record, 'c', 'add', 0, grabbed)).toEqual([ 'b', 'x', 'c' ]);
		expect(weekDropLinks(unassigned, 'c', 'add', 0, grabbed)).toEqual([ 'c' ]);
		expect(weekDropLinks(unassigned, 'c', 'move', 1, grabbed)).toEqual([ 'c' ]);
	});
});
