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

export const NO_DATE_DAY: Day = { y: 0, m: 0, d: 0 };

export function isNoDateDay ({ y, m, d }: Day) {
	return y == 0 && m == 0 && d == 0;
};

export function calendarDayFilters (relationKey: string, format: I.RelationType, first: Day, last: Day = first): I.Filter[] {
	if (isNoDateDay(first)) {
		return [ { relationKey, condition: I.FilterCondition.Empty, value: null, format } ];
	};
	return [
		{ relationKey, condition: I.FilterCondition.GreaterOrEqual, value: U.Date.timestamp(first.y, first.m, first.d, 0, 0, 0), quickOption: I.FilterQuickOption.ExactDate, format },
		{ relationKey, condition: I.FilterCondition.LessOrEqual, value: U.Date.timestamp(last.y, last.m, last.d, 23, 59, 59), quickOption: I.FilterQuickOption.ExactDate, format },
	];
};

export function dayKey ({ y, m, d }: Day) {
	return [ y, m, d ].join('-');
};

export function weekTarget (scope: string, day: Day, lane = '', record = '', subscriptionId = '') {
	return [ 'calendarWeek', scope, dayKey(day), lane, record, subscriptionId ].map(encodeURIComponent).join('~');
};

const activeWeekDays = new Map<string, string>();

export function registerWeekDay (scope: string, day: Day, subId: string) {
	const key = weekTarget(scope, day);
	activeWeekDays.set(subId, key);
	return () => {
		if (activeWeekDays.get(subId) == key) activeWeekDays.delete(subId);
	};
};

export function isActiveWeekDay (scope: string, day: Day, subId: string) {
	return activeWeekDays.get(subId) == weekTarget(scope, day);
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
		if (expectedType == 'calendarWeek' && !isNoDateDay({ y, m, d }) && (m < 1 || m > 12 || d < 1 || d > 31)) return null;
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
	if (isNoDateDay(day)) return null;
	const { y, m, d } = day;
	const start = U.Date.timestamp(y, m, d, 0, 0, 0);
	const end = U.Date.timestamp(y, m, d, 23, 59, 59);
	const value = targetValue ? targetValue + (position == I.BlockPosition.Bottom ? 1 : 0) : start;
	return Math.max(start, Math.min(end, value));
};
