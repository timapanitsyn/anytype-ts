import { describe, expect, it, vi } from 'vitest';
import { observe } from 'mobx';
import * as I from 'Interface';
import Filter from 'Model/filter';
import Sort from 'Model/sort';
import Dataview from 'Lib/dataview';
import UtilDate from 'Lib/util/date';
import NativeRelation from 'Lib/relation';
import { Encode } from 'Lib/api/struct';
import { calendarDayFilters, calendarQueryOptions, moveGroupValues, dayKey, parseWeekTarget, weekTarget, monthTarget, parseMonthTarget, NO_DATE_DAY, isNoDateDay, dropTimestamp, registerWeekDay, isActiveWeekDay, canWrite } from './week';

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

describe('week without a date', () => {
	const scope = 'root:block:view:date::week';
	const date = { y: 2026, m: 12, d: 31 };

	it('uses a distinct sentinel and preserves scope in the drag target', () => {
		const target = weekTarget(scope, NO_DATE_DAY, '', 'record', 'undated-sub');
		expect(isNoDateDay(NO_DATE_DAY)).toBe(true);
		expect(isNoDateDay(date)).toBe(false);
		expect(parseWeekTarget(scope, target)).toEqual({ day: NO_DATE_DAY, lane: '', record: 'record', subscriptionId: 'undated-sub' });
		expect(parseWeekTarget('different-week', target)).toBeNull();
		expect(parseWeekTarget(scope, weekTarget(scope, { y: 2026, m: 0, d: 0 }))).toBeNull();
	});

	it('registers only active destination subscriptions for the current scoped day', () => {
		const unregisterDated = registerWeekDay(scope, date, 'dated-sub');
		const unregisterUndated = registerWeekDay(scope, NO_DATE_DAY, 'undated-sub');
		try {
			expect(isActiveWeekDay(scope, date, 'dated-sub')).toBe(true);
			expect(isActiveWeekDay(scope, NO_DATE_DAY, 'undated-sub')).toBe(true);
			expect(isActiveWeekDay(scope, NO_DATE_DAY, 'dated-sub')).toBe(false);
			expect(isActiveWeekDay('different-week', NO_DATE_DAY, 'undated-sub')).toBe(false);
			unregisterUndated();
			expect(isActiveWeekDay(scope, NO_DATE_DAY, 'undated-sub')).toBe(false);
		} finally {
			unregisterDated();
			unregisterUndated();
		};
	});

	it('requests empty dates with an explicit native null alongside existing filters and search results', () => {
		vi.stubGlobal('U', { Date: UtilDate });
		vi.stubGlobal('Dataview', Dataview);
		vi.stubGlobal('Relation', NativeRelation);
		vi.stubGlobal('S', { Record: { getRelationByKey: (key: string) => key == 'date' ? { relationKey: key, format: I.RelationType.Date } : null } });
		try {
			const search = { relationKey: 'id', condition: I.FilterCondition.In, value: [ 'record' ] };
			const active = { relationKey: 'status', condition: I.FilterCondition.In, value: [ 'todo' ] };
			const filters = calendarQueryOptions('root', [ active, search, ...calendarDayFilters('date', I.RelationType.Date, NO_DATE_DAY) ], []).filters;
			expect(filters).toEqual([ active, search, expect.objectContaining({ relationKey: 'date', condition: I.FilterCondition.Empty, value: null, format: I.RelationType.Date }) ]);
			expect(calendarDayFilters('date', I.RelationType.Date, date)).toEqual([
				expect.objectContaining({ condition: I.FilterCondition.GreaterOrEqual, value: UtilDate.timestamp(date.y, date.m, date.d, 0, 0, 0) }),
				expect.objectContaining({ condition: I.FilterCondition.LessOrEqual, value: UtilDate.timestamp(date.y, date.m, date.d, 23, 59, 59) }),
			]);
		} finally {
			vi.unstubAllGlobals();
		};
	});

	it('clears only with native null and assigns normal dates at the existing insertion time', () => {
		vi.stubGlobal('U', { Date: UtilDate });
		try {
			const timestamp = UtilDate.timestamp(date.y, date.m, date.d, 12, 0, 0);
			expect(Encode.value(dropTimestamp(NO_DATE_DAY, timestamp, I.BlockPosition.Bottom))).toBeNull();
			expect(dropTimestamp(date, null, I.BlockPosition.Bottom)).toBe(UtilDate.timestamp(date.y, date.m, date.d, 0, 0, 0));
			expect(dropTimestamp(date, timestamp, I.BlockPosition.Bottom)).toBe(timestamp + 1);
		} finally {
			vi.unstubAllGlobals();
		};
	});

	it('requires writable view, writable relation, and writable record for either operation', () => {
		vi.stubGlobal('S', { Block: { isAllowed: (restrictions: any[]) => !restrictions?.length } });
		try {
			expect(canWrite(false, { isReadonlyValue: false }, { id: 'record' })).toBe(true);
			expect(canWrite(true, { isReadonlyValue: false }, { id: 'record' })).toBe(false);
			expect(canWrite(false, { isReadonlyValue: true }, { id: 'record' })).toBe(false);
			expect(canWrite(false, { isReadonlyValue: false }, { id: 'record', restrictions: [ I.RestrictionObject.Details ] })).toBe(false);
		} finally {
			vi.unstubAllGlobals();
		};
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
