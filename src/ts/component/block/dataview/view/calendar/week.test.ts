import { describe, expect, it, vi } from 'vitest';
import { observe } from 'mobx';
import * as I from 'Interface';
import Filter from 'Model/filter';
import Sort from 'Model/sort';
import Dataview from 'Lib/dataview';
import { calendarQueryOptions, moveGroupValues, dayKey, parseWeekTarget, weekTarget, monthTarget, parseMonthTarget } from './week';

describe('calendar query preparation', () => {
	it('maps status, assignee, nested filters and sort without changing the observable view settings', () => {
		const relations = {
			status: { format: I.RelationType.Select },
			assignee: { format: I.RelationType.Object },
			lastModifiedDate: { format: I.RelationType.Date, includeTime: true },
		};
		vi.stubGlobal('Dataview', Dataview);
		vi.stubGlobal('S', { Record: { getRelationByKey: key => relations[key] }, Auth: {}, Common: {} });
		vi.stubGlobal('Relation', {
			isArrayType: format => [ I.RelationType.Select, I.RelationType.Object ].includes(format),
			formatValue: (relation, value) => value.slice(),
			getFilterTemplateOption: () => null,
		});
		const status = new Filter({ relationKey: 'status', condition: I.FilterCondition.In, value: [ 'active' ] });
		const group = new Filter({ relationKey: '', condition: I.FilterCondition.None, value: '', operator: I.FilterOperator.And,
			nestedFilters: [ { relationKey: 'assignee', condition: I.FilterCondition.In, value: [ 'participant' ] } ] });
		const assignee = group.nestedFilters[0];
		const sort = new Sort({ relationKey: 'lastModifiedDate', type: I.SortType.Desc });
		const changed = vi.fn();
		const stop = [ observe(status, 'value', changed), observe(group, 'nestedFilters', changed), observe(assignee, 'value', changed) ];
		try {
			const first = calendarQueryOptions('root', [ status, group ], [ sort ]);
			for (let i = 0; i < 7; ++i) {
				expect(calendarQueryOptions('root', [ status, group ], [ sort ])).toEqual(first);
			};
			expect(first.filters[0]).toMatchObject({ format: I.RelationType.Select, value: [ 'active' ] });
			expect(first.filters[1].nestedFilters[0]).toMatchObject({ format: I.RelationType.Object, value: [ 'participant' ] });
			expect(first.sorts[0]).toMatchObject({ format: I.RelationType.Date, includeTime: true });
			expect(status).not.toHaveProperty('format');
			expect(sort).not.toHaveProperty('format');
			expect(changed).not.toHaveBeenCalled();
		} finally {
			stop.forEach(dispose => dispose());
			vi.unstubAllGlobals();
		};
	});
});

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

describe('monthly calendar drag targets', () => {
	it('carries the destination subscription and rejects other calendar appearances', () => {
		const day = { y: 2026, m: 12, d: 31 };
		const target = monthTarget('root:block-1', day, 'object', 'destination-sub');
		expect(parseMonthTarget('root:block-1', target)).toEqual({ day, lane: '', record: 'object', subscriptionId: 'destination-sub' });
		expect(parseMonthTarget('root:block-2', target)).toBeNull();
		expect(parseWeekTarget('root:block-1', target)).toBeNull();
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
