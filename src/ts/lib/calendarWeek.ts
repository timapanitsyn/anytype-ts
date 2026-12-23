import { useCallback, useSyncExternalStore } from 'react';
import * as I from 'Interface';
import Storage from 'Lib/storage';
import { cardColorRelationTypes, getCardColorOptions } from './cardColor';

export interface CalendarPreferences {
	period: 'month' | 'week';
	groupRelationKey: string;
	colorRelationKey: string;
	showWeekends: boolean;
	showNoDate: boolean;
	noDateCollapsed: boolean;
};

const DEFAULT: CalendarPreferences = { period: 'month', groupRelationKey: '', colorRelationKey: '', showWeekends: true, showNoDate: false, noDateCollapsed: false };
const snapshots = new Map<string, CalendarPreferences>();
const listeners = new Map<string, Set<() => void>>();
const MAX_SNAPSHOTS = 256;

const cacheSnapshot = (key: string, value: CalendarPreferences) => {
	snapshots.delete(key);
	snapshots.set(key, value);

	if (snapshots.size > MAX_SNAPSHOTS) {
		for (const cachedKey of snapshots.keys()) {
			if (cachedKey != key && !listeners.has(cachedKey)) {
				snapshots.delete(cachedKey);
				break;
			};
		};
	};
};

export const calendarPreferenceKey = (accountId: string, spaceId: string, rootId: string, blockId: string, viewId: string): string => {
	return `calendarWeek:${JSON.stringify([ accountId, spaceId, rootId, blockId, viewId ])}`;
};

export const getCalendarPreferenceKey = (rootId: string, blockId: string, viewId: string): string => {
	return calendarPreferenceKey(Storage.getAccountId(), S.Common.space, rootId, blockId, viewId);
};

export const readCalendarPreferences = (key: string): CalendarPreferences => {
	if (!snapshots.has(key)) {
		let stored: Partial<CalendarPreferences>;
		try {
			stored = Storage.get(key, true);
		} catch (error) {
			console.warn('[Calendar preferences] Local storage unavailable', error);
		};
		cacheSnapshot(key, {
			period: stored?.period == 'week' ? 'week' : DEFAULT.period,
			groupRelationKey: typeof stored?.groupRelationKey == 'string' ? stored.groupRelationKey : DEFAULT.groupRelationKey,
			colorRelationKey: typeof stored?.colorRelationKey == 'string' ? stored.colorRelationKey : DEFAULT.colorRelationKey,
			showWeekends: typeof stored?.showWeekends == 'boolean' ? stored.showWeekends : DEFAULT.showWeekends,
			showNoDate: typeof stored?.showNoDate == 'boolean' ? stored.showNoDate : DEFAULT.showNoDate,
			noDateCollapsed: typeof stored?.noDateCollapsed == 'boolean' ? stored.noDateCollapsed : DEFAULT.noDateCollapsed,
		});
	};
	return snapshots.get(key);
};

export const subscribeCalendarPreferences = (key: string, listener: () => void): (() => void) => {
	if (!listeners.has(key)) {
		listeners.set(key, new Set());
	};
	const set = listeners.get(key);
	set.add(listener);

	return () => {
		set.delete(listener);
		if (!set.size) {
			listeners.delete(key);
		};
	};
};

export const writeCalendarPreferences = (key: string, patch: Partial<CalendarPreferences>) => {
	const prev = readCalendarPreferences(key);
	const next = { ...prev, ...patch };
	if (prev.period == next.period && prev.groupRelationKey == next.groupRelationKey && prev.colorRelationKey == next.colorRelationKey && prev.showWeekends == next.showWeekends && prev.showNoDate == next.showNoDate && prev.noDateCollapsed == next.noDateCollapsed) {
		return;
	};
	try {
		Storage.set(key, next, true);
	} catch (error) {
		console.warn('[Calendar preferences] Could not persist local settings', error);
	};
	cacheSnapshot(key, next);
	listeners.get(key)?.forEach(listener => listener());
};

export const useCalendarPreferences = (key: string): CalendarPreferences => {
	const subscribe = useCallback(listener => subscribeCalendarPreferences(key, listener), [ key ]);
	const getSnapshot = useCallback(() => readCalendarPreferences(key), [ key ]);
	return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
};

export const getCalendarWeekRelationTypes = (color: boolean) => color ? [ ...cardColorRelationTypes ] : [ ...cardColorRelationTypes, I.RelationType.Object ];

export const getCalendarWeekRelationOptions = (rootId: string, blockId: string, color: boolean) => {
	if (color) return getCardColorOptions(rootId, blockId);
	const types = getCalendarWeekRelationTypes(false);
	const setOf = Relation.getSetOfObjects(rootId, rootId, I.ObjectLayout.Relation);
	const relations = setOf.concat(S.Record.getDataviewRelations(rootId, blockId));
	const options = relations.filter(it => it && types.includes(it.format) && !it.isHidden && !it.isDeleted && !it.isArchived);

	return U.Common.arrayUniqueObjects(options, 'relationKey').map(it => ({
		id: it.relationKey,
		name: it.name,
		object: { relationFormat: it.format, layout: I.ObjectLayout.Relation },
	}));
};

// Let the existing calendar date helpers supply first-day preference, weekday
// flags and the trailing/leading dates at a month or year boundary.
export const getCalendarWeek = (anchor: number) => {
	const { y, m, d } = U.Date.getCalendarDateParam(anchor);
	const month = U.Date.getCalendarMonth(anchor);
	const index = month.findIndex(item => item.y == y && item.m == m && item.d == d);
	const start = Math.floor(index / 7) * 7;
	return month.slice(start, start + 7);
};

export const getVisibleCalendarWeek = (dates: ReturnType<typeof getCalendarWeek>, showWeekends: boolean): ReturnType<typeof getCalendarWeek> =>
	showWeekends ? dates : dates.filter(day => !day.isWeekend);

export const shiftCalendarWeek = (anchor: number, direction: number): number => {
	const { y, m, d } = U.Date.getCalendarDateParam(anchor);
	return U.Date.timestamp(y, m, d + direction * 7, 12);
};

export const selectCalendarMonth = (anchor: number, year: number, month: number): number => {
	const { d } = U.Date.getCalendarDateParam(anchor);
	return U.Date.timestamp(year, month, Math.min(d, U.Date.getMonthDays(year)[month]), 12);
};

export const formatCalendarWeekRange = (dates: ReturnType<typeof getCalendarWeek>, lang: string): string => {
	const start = dates[0];
	const end = dates[dates.length - 1];
	const formatter = new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', year: 'numeric' }) as Intl.DateTimeFormat & { formatRange?: (from: Date, to: Date) => string };
	const from = new Date(start.ts * 1000);
	const to = new Date(end.ts * 1000);
	// Supported by the desktop Chromium version, with a fallback for older web clients.
	if (typeof formatter.formatRange == 'function') {
		return formatter.formatRange(from, to);
	};
	return `${formatter.format(from)} – ${formatter.format(to)}`;
};
