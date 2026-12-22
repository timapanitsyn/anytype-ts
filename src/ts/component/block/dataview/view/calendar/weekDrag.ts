import { changeLinks, LinkAction } from '../board/drag';
import { Day, dayKey, isNoDateDay, NO_DATE_DAY, parseWeekTarget, weekTarget } from './week';

export type WeekTarget = NonNullable<ReturnType<typeof parseWeekTarget>>;

export interface WeekSource {
	date: number | null;
	values: string[];
};

export interface WeekDragRecord extends WeekSource {
	id: string;
	targets: WeekTarget[];
};

export const pendingWeekRecords = new Set<string>();

export function timestampDay (timestamp: number) {
	return timestamp ? U.Date.date('Y-n-j', timestamp) : dayKey(NO_DATE_DAY);
};

export function readWeekDrag (scope: string, selected: string[], read: (target: WeekTarget) => WeekSource | null): WeekDragRecord[] | null {
	const memberships = new Map<string, Set<string>>();
	const records = new Map<string, WeekDragRecord>();
	for (const id of new Set(selected)) {
		const target = parseWeekTarget(scope, id);
		if (!target?.record || !target.subscriptionId) return null;
		if (!memberships.has(target.subscriptionId)) {
			memberships.set(target.subscriptionId, new Set(S.Record.getRecordIds(target.subscriptionId, '')));
		};
		if (!memberships.get(target.subscriptionId).has(target.record)) return null;
		const source = read(target);
		if (!source || timestampDay(source.date) != dayKey(target.day)) return null;
		const previous = records.get(target.record);
		if (previous) {
			if (previous.date !== source.date || !sameValues(previous.values, source.values)) return null;
			previous.targets.push(target);
		} else {
			records.set(target.record, { id: target.record, date: source.date, values: source.values.slice(), targets: [ target ] });
		};
	};
	return records.size ? Array.from(records.values()) : null;
};

export function getWeekDragPreview (scope: string, records: WeekDragRecord[], grabbedId: string, node: HTMLElement): {
	getNode: () => HTMLElement;
	getRecordNode: (id: string) => HTMLElement | null | undefined;
} {
	const targets = new Map(records.map(it => [ it.id, it.targets[0] ]));
	return {
		getNode: () => node,
		getRecordNode: (id: string) => {
			const target = targets.get(id);
			return id == grabbedId ? node : target && U.Dom.get(`record-${weekTarget(scope, target.day, target.lane, id, target.subscriptionId)}`);
		},
	};
};

export function sameValues (a: string[], b: string[]) {
	return a.length == b.length && a.every(it => b.includes(it));
};

export function sameWeekDrag (captured: WeekDragRecord[], live: WeekDragRecord[] | null) {
	return !!live && captured.length == live.length && captured.every((it, i) =>
		it.id == live[i].id && it.date === live[i].date && sameValues(it.values, live[i].values));
};

export function weekDragIdsMatch (records: WeekDragRecord[], ids: string[]) {
	const selected = new Set(ids);
	return ids.length == records.length && records.every(it => selected.has(it.id));
};

export function weekDropDate (date: number, destination: Day): number | null {
	if (timestampDay(date) == dayKey(destination)) return date;
	if (isNoDateDay(destination)) return null;
	const time = date ? new Date(date * 1000) : null;
	return U.Date.timestamp(destination.y, destination.m, destination.d, time?.getHours(), time?.getMinutes(), time?.getSeconds());
};

export function weekDropLinks (record: WeekDragRecord, destination: string, action: LinkAction, maxCount: number, grabbed: WeekTarget): string[] | null {
	const lanes = Array.from(new Set(record.targets.map(it => it.lane)));
	if (lanes.length == 1) {
		// Assigning an ungrouped object has the same result for either choice.
		return changeLinks(record.values, lanes[0], destination, lanes[0] ? action : 'move', maxCount);
	};
	if (action == 'add') {
		return changeLinks(record.values, lanes[0], destination, action, maxCount);
	};
	if (record.id == grabbed.record && lanes.includes(grabbed.lane)) {
		return changeLinks(record.values, grabbed.lane, destination, action, maxCount);
	};
	// Other selected objects appearing in several lanes have no unique source.
	// Only accept a move when they already appear in the destination lane.
	return lanes.includes(destination) ? record.values : null;
};
