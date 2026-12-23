import { observable, runInAction } from 'mobx';
import * as I from 'Interface';
import Storage from 'Lib/storage';

interface GroupPreference {
	groupId: string;
	index: number;
	isHidden?: boolean;
	bgColor?: string;
};

interface BoardPreferences {
	relationKey: string;
	colorRelationKey: string;
	groups: Record<string, GroupPreference[]>;
	orders: Record<string, Record<string, string[]>>;
};

const snapshots = new Map<string, ReturnType<typeof observable.box<BoardPreferences>>>();
const preferenceKey = (rootId: string, blockId: string, viewId: string) => `boardGrouping:${JSON.stringify([ Storage.getAccountId(), S.Common.space, rootId, blockId, viewId ])}`;

const preferenceBox = (rootId: string, blockId: string, viewId: string) => {
	const key = preferenceKey(rootId, blockId, viewId);
	if (!snapshots.has(key)) {
		let stored: Partial<BoardPreferences>;
		try { stored = Storage.get(key, true); } catch { /* local storage unavailable */ };
		snapshots.set(key, observable.box({ relationKey: stored?.relationKey || '', colorRelationKey: typeof stored?.colorRelationKey == 'string' ? stored.colorRelationKey : '', groups: stored?.groups || {}, orders: stored?.orders || {} }, { deep: false }));
	};
	return snapshots.get(key);
};

export const readBoardPreferences = (rootId: string, blockId: string, viewId: string) => preferenceBox(rootId, blockId, viewId).get();

export const writeBoardPreferences = (rootId: string, blockId: string, viewId: string, patch: Partial<BoardPreferences>) => {
	const box = preferenceBox(rootId, blockId, viewId);
	const next = { ...box.get(), ...patch };
	try { Storage.set(preferenceKey(rootId, blockId, viewId), next, true); } catch { /* retain session settings */ };
	runInAction(() => box.set(next));
};

export const isMultiValueBoardFormat = (format: I.RelationType) => [ I.RelationType.Object, I.RelationType.MultiSelect ].includes(format);

export const getObjectBoardOptions = (rootId: string, blockId: string, targetId = rootId) => {
	const relations = Relation.getSetOfObjects(rootId, targetId, I.ObjectLayout.Relation).concat(S.Record.getDataviewRelations(rootId, blockId));
	return U.Common.arrayUniqueObjects(relations.filter(it => it && it.format == I.RelationType.Object && !it.isHidden && !it.isDeleted && !it.isArchived), 'relationKey').map(it => ({
		id: it.relationKey,
		name: it.name,
		object: { relationFormat: it.format, layout: I.ObjectLayout.Relation },
	}));
};

export const getEffectiveBoardView = (rootId: string, blockId: string, view: I.View, targetId = rootId): I.View => {
	if (!view || view.type != I.ViewType.Board) return view;
	const { relationKey } = readBoardPreferences(rootId, blockId, view.id);
	if (!relationKey) return view;
	const relation = S.Record.getRelationByKey(relationKey);
	if (!relation || relation.format != I.RelationType.Object || relation.isDeleted || relation.isArchived || relation.isHidden) return view;
	const sourceIds = Relation.getArrayValue(S.Detail.getRaw(rootId, targetId, [ 'setOf' ]).setOf);
	if (!S.Record.getDataviewRelationKeys(rootId, blockId).includes(relationKey) && !sourceIds.includes(relation.id)) return view;
	// The view is a model with prototype methods. A shallow receiver keeps methods
	// available without editing the saved grouping property.
	return Object.assign(Object.create(Object.getPrototypeOf(view)), { ...view, groupRelationKey: relationKey });
};

export const objectBoardGroupIds = (values: unknown[]): string[] => {
	const ids = new Set<string>();
	for (const value of values) {
		for (const id of Array.isArray(value) ? value : [ value ]) {
			if (typeof id == 'string' && id) ids.add(id);
		};
	};
	return [ ...ids ].sort();
};

export const buildObjectBoardGroups = (ids: string[], saved: GroupPreference[], defaultColors: Record<string, string> = {}) => {
	const order = new Map(saved.map(it => [ it.groupId, it ]));
	return [ 'empty', ...ids ].map(id => ({ id, value: id == 'empty' ? [] : [ id ], isHidden: !!order.get(id)?.isHidden, bgColor: order.get(id)?.bgColor || defaultColors[id] || 'grey' }))
		.sort((a, b) => (order.get(a.id)?.index ?? Number.MAX_SAFE_INTEGER) - (order.get(b.id)?.index ?? Number.MAX_SAFE_INTEGER));
};
