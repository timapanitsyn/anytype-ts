import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Storage from 'Lib/storage';
import UtilDate from './util/date';
import * as I from 'Interface';
import { calendarPreferenceKey, formatCalendarWeekRange, getCalendarWeek, getVisibleCalendarWeek, getCalendarWeekRelationTypes, readCalendarPreferences, selectCalendarMonth, shiftCalendarWeek, subscribeCalendarPreferences, writeCalendarPreferences } from './calendarWeek';

vi.mock('Lib/storage', () => ({ default: { get: vi.fn(), set: vi.fn() } }));

describe('calendar preferences', () => {
	it('defaults to the original month for existing views, scopes changes and writes only local storage', () => {
		const base = [ 'account', 'space', 'root', 'block', 'view' ] as const;
		const key = calendarPreferenceKey(...base);
		const related = base.map((value, i) => {
			const scope: [ string, string, string, string, string ] = [ ...base ];
			scope[i] = `${value}-other`;
			return calendarPreferenceKey(...scope);
		});
		const listener = vi.fn();
		const otherListener = vi.fn();
		const unsubscribe = subscribeCalendarPreferences(key, listener);
		const unsubscribeOther = subscribeCalendarPreferences(related[0], otherListener);
		const defaults = { period: 'month', groupRelationKey: '', colorRelationKey: '', showWeekends: true, showNoDate: false, noDateCollapsed: false };

		expect(readCalendarPreferences(key)).toEqual(defaults);
		writeCalendarPreferences(key, { period: 'week', groupRelationKey: 'assignee' });
		writeCalendarPreferences(key, { colorRelationKey: 'status', showWeekends: false, showNoDate: true, noDateCollapsed: true });
		expect(readCalendarPreferences(key)).toEqual({ period: 'week', groupRelationKey: 'assignee', colorRelationKey: 'status', showWeekends: false, showNoDate: true, noDateCollapsed: true });
		expect(Storage.set).toHaveBeenLastCalledWith(key, readCalendarPreferences(key), true);
		expect(listener).toHaveBeenCalledTimes(2);
		expect(otherListener).not.toHaveBeenCalled();
		for (const other of related) {
			expect(readCalendarPreferences(other)).toEqual(defaults);
		};

		writeCalendarPreferences(key, { period: 'month' });
		expect(readCalendarPreferences(key)).toEqual({ period: 'month', groupRelationKey: 'assignee', colorRelationKey: 'status', showWeekends: false, showNoDate: true, noDateCollapsed: true });
		unsubscribe();
		unsubscribeOther();
		writeCalendarPreferences(key, { period: 'week' });
		expect(listener).toHaveBeenCalledTimes(3);
	});

	it('reads persisted preferences and normalizes malformed fields', () => {
		vi.mocked(Storage.get).mockReturnValueOnce({ period: 'week', groupRelationKey: 123, colorRelationKey: 'priority', showWeekends: 'invalid' });
		expect(readCalendarPreferences('calendarWeek:persisted')).toEqual({ period: 'week', groupRelationKey: '', colorRelationKey: 'priority', showWeekends: true, showNoDate: false, noDateCollapsed: false });
		expect(Storage.get).toHaveBeenLastCalledWith('calendarWeek:persisted', true);
	});

	it('keeps the collapsed preference independently of No date visibility', () => {
		const key = 'calendarWeek:collapse';
		writeCalendarPreferences(key, { showNoDate: true, noDateCollapsed: true });
		writeCalendarPreferences(key, { showNoDate: false });
		expect(readCalendarPreferences(key)).toMatchObject({ showNoDate: false, noDateCollapsed: true });
		writeCalendarPreferences(key, { showNoDate: true });
		expect(readCalendarPreferences(key)).toMatchObject({ showNoDate: true, noDateCollapsed: true });
	});

	it('keeps preferences reactive for this session when local storage is unavailable', () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const key = 'calendarWeek:unavailable';
		const listener = vi.fn();
		const unsubscribe = subscribeCalendarPreferences(key, listener);
		vi.mocked(Storage.get).mockImplementationOnce(() => { throw new Error('unavailable'); });
		vi.mocked(Storage.set).mockImplementationOnce(() => { throw new Error('unavailable'); });

		expect(readCalendarPreferences(key).period).toBe('month');
		writeCalendarPreferences(key, { period: 'week' });
		expect(readCalendarPreferences(key).period).toBe('week');
		expect(listener).toHaveBeenCalledOnce();

		unsubscribe();
		warn.mockRestore();
	});
});

describe('calendar week dates', () => {
	const common = { firstDay: 1 };
	const dateParts = (value: number) => UtilDate.getCalendarDateParam(value);

	beforeEach(() => {
		common.firstDay = 1;
		vi.stubGlobal('U', { Date: UtilDate });
		vi.stubGlobal('S', { Common: common });
		vi.stubGlobal('J', { Constant: { monthDays: { 1: 31, 2: 28, 3: 31, 4: 30, 5: 31, 6: 30, 7: 31, 8: 31, 9: 30, 10: 31, 11: 30, 12: 31 } } });
	});

	afterEach(() => vi.unstubAllGlobals());

	it('contains seven aligned days, including the end of one year and start of the next', () => {
		const anchor = UtilDate.timestamp(2025, 1, 1, 12);
		const dates = getCalendarWeek(anchor);
		expect(dates.map(it => [ it.y, it.m, it.d ])).toEqual([
			[ 2024, 12, 30 ], [ 2024, 12, 31 ], [ 2025, 1, 1 ], [ 2025, 1, 2 ], [ 2025, 1, 3 ], [ 2025, 1, 4 ], [ 2025, 1, 5 ],
		]);
		expect(formatCalendarWeekRange(dates, 'en-US')).toContain('2024');
		expect(formatCalendarWeekRange(dates, 'en-US')).toContain('2025');

		common.firstDay = 7;
		const sundayStart = getCalendarWeek(anchor);
		expect(sundayStart.map(it => it.wd)).toEqual([ 7, 1, 2, 3, 4, 5, 6 ]);
		expect(sundayStart.map(it => it.d)).toEqual([ 29, 30, 31, 1, 2, 3, 4 ]);
	});

	it('retains the correct Monday through Friday dates regardless of first-day preference', () => {
		const anchor = UtilDate.timestamp(2025, 1, 1, 12);
		const expected = [ [ 2024, 12, 30 ], [ 2024, 12, 31 ], [ 2025, 1, 1 ], [ 2025, 1, 2 ], [ 2025, 1, 3 ] ];
		for (const firstDay of [ 1, 7 ]) {
			common.firstDay = firstDay;
			const fullWeek = getCalendarWeek(anchor);
			const weekdays = getVisibleCalendarWeek(fullWeek, false);
			expect(weekdays.map(it => it.wd)).toEqual([ 1, 2, 3, 4, 5 ]);
			expect(weekdays.map(it => [ it.y, it.m, it.d ])).toEqual(expected);
			expect(getVisibleCalendarWeek(fullWeek, true)).toEqual(fullWeek);
			expect(fullWeek).toHaveLength(7);
		};
	});

	it('advances by civil days through spring and autumn transitions and clamps to leap day', () => {
		const spring = UtilDate.timestamp(2024, 3, 6, 12);
		const autumn = UtilDate.timestamp(2024, 10, 30, 12);
		expect(dateParts(shiftCalendarWeek(spring, 1))).toEqual({ y: 2024, m: 3, d: 13 });
		expect(dateParts(shiftCalendarWeek(autumn, 1))).toEqual({ y: 2024, m: 11, d: 6 });
		expect(dateParts(shiftCalendarWeek(shiftCalendarWeek(spring, 1), -1))).toEqual(dateParts(spring));
		expect(dateParts(selectCalendarMonth(UtilDate.timestamp(2024, 1, 31), 2024, 2))).toEqual({ y: 2024, m: 2, d: 29 });
		expect(dateParts(selectCalendarMonth(UtilDate.timestamp(2024, 2, 29), 2025, 2))).toEqual({ y: 2025, m: 2, d: 28 });
	});
});


describe('Week property selection and creation formats', () => {
	it('allows linked objects for row grouping but limits color to select properties', () => {
		expect(getCalendarWeekRelationTypes(false)).toEqual([ I.RelationType.Select, I.RelationType.MultiSelect, I.RelationType.Object ]);
		expect(getCalendarWeekRelationTypes(true)).toEqual([ I.RelationType.Select, I.RelationType.MultiSelect ]);
	});
});
