import * as I from 'Interface';

export const DAY_PREVIEW_LIMIT = 4;
export const COMPACT_PREVIEW_LIMIT = 8;
export const WEEK_LIMIT = 500;
export const WEEK_MAX = 2000;

export function calendarQueryOptions (rootId: string, filters: I.Filter[], sorts: I.Sort[]) {
	// The native mappers modify their argument. Mapping an observable view model
	// during an observer render would invalidate the other calendar cells.
	return {
		filters: filters.map(it => Dataview.filterMapper({ ...it }, { rootId })),
		sorts: sorts.map(it => Dataview.sortMapper({ ...it })),
	};
};

export function weekRelations (props: I.ViewComponent) {
	return props.getVisibleRelations().filter(it => it.relationKey != 'name');
};

export function previewLimit (props: I.ViewComponent) {
	return weekRelations(props).length ? DAY_PREVIEW_LIMIT : COMPACT_PREVIEW_LIMIT;
};

export function weekKeys (props: I.ViewComponent, ...extra: string[]) {
	return U.Common.arrayUnique(props.getKeys(props.getView().id).concat(extra.filter(Boolean)));
};

export function weekScope (props: I.ViewComponent, groupKey = '', weekInstanceId = '') {
	const view = props.getView();
	return [ props.getSubId(), view.id, view.groupRelationKey, groupKey, weekInstanceId ].join(':');
};

export interface Day {
	y: number;
	m: number;
	d: number;
};

export function dayKey ({ y, m, d }: Day) {
	return [ y, m, d ].join('-');
};

export function weekTarget (scope: string, day: Day, lane = '', record = '', subscriptionId = '') {
	return [ 'calendarWeek', scope, dayKey(day), lane, record, subscriptionId ].map(encodeURIComponent).join('~');
};

export function monthTarget (scope: string, day: Day, record = '', subscriptionId = '') {
	return [ 'calendarMonth', scope, dayKey(day), '', record, subscriptionId ].map(encodeURIComponent).join('~');
};

export function parseMonthTarget (scope: string, target: string) {
	return parseCalendarTarget('calendarMonth', scope, target);
};

export function parseWeekTarget (scope: string, target: string) {
	return parseCalendarTarget('calendarWeek', scope, target);
};

function parseCalendarTarget (expectedType: string, scope: string, target: string) {
	try {
		const [ type, targetScope, date, lane, record, subscriptionId ] = target.split('~').map(decodeURIComponent);
		if (type != expectedType || targetScope != scope || !/^\d{1,4}-\d{1,2}-\d{1,2}$/.test(date)) {
			return null;
		};
		const [ y, m, d ] = date.split('-').map(Number);
		return { day: { y, m, d }, lane, record, subscriptionId };
	} catch {
		return null;
	};
};

export function canWrite (readonly: boolean, relation: any, record: any) {
	return !readonly && relation && !relation.isReadonlyValue && record && !record._empty_ && !record.isReadonly &&
		S.Block.isAllowed(record.restrictions, [ I.RestrictionObject.Details ]);
};

/** A move replaces just its source lane's value and retains other values. Null rejects an invalid move. */
export function moveGroupValues (values: string[], source: string, target: string, single: boolean, maxCount = 0): string[] | null {
	if (source == target) {
		return values;
	};
	if (single) {
		return target ? [ target ] : [];
	};
	const remaining = values.filter(it => it != source);
	if (!target) {
		return remaining.length ? null : [];
	};
	const next = remaining.includes(target) ? remaining : remaining.concat(target);
	return maxCount && next.length > maxCount ? null : next;
};

export function dropTimestamp (day: Day, targetValue: number, position: I.BlockPosition) {
	const { y, m, d } = day;
	const start = U.Date.timestamp(y, m, d, 0, 0, 0);
	const end = U.Date.timestamp(y, m, d, 23, 59, 59);
	const value = targetValue ? targetValue + (position == I.BlockPosition.Bottom ? 1 : 0) : start;
	return Math.max(start, Math.min(end, value));
};
