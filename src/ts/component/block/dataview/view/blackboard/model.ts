import * as I from 'Interface';
import Storage from 'Lib/storage';

export const DEFAULT_HEIGHT = 500;
export const MIN_HEIGHT = 200;
export const MAX_HEIGHT = 1600;

export interface BlackboardPoint {
	x: number;
	y: number;
};

export interface BlackboardState {
	enabled: boolean;
	height: number;
	positions: Record<string, BlackboardPoint>;
};

export const blackboardPreferenceKey = (accountId: string, spaceId: string, rootId: string, blockId: string, viewId: string) => {
	return `blackboard:${JSON.stringify([ accountId, spaceId, rootId, blockId, viewId ])}`;
};

export const clampHeight = (height: number) => Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, height));

export const readBlackboard = (key: string): BlackboardState => {
	let stored: Partial<BlackboardState>;
	try {
		stored = Storage.get(key, true);
	} catch (error) {
		console.warn('[Blackboard] Local storage unavailable', error);
	};
	const positions = {};
	for (const [ id, point ] of Object.entries(stored?.positions || {})) {
		if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) {
			positions[id] = { x: Math.max(0, point.x), y: Math.max(0, point.y) };
		};
	};
	return {
		enabled: stored?.enabled === true,
		height: Number.isFinite(stored?.height) ? clampHeight(stored.height) : DEFAULT_HEIGHT,
		positions,
	};
};

const GRID = 32;

export const availablePoint = (positions: Record<string, BlackboardPoint>, start: BlackboardPoint, columns: number): BlackboardPoint => {
	const occupied = new Set(Object.values(positions).map(point => `${Math.round(point.x / GRID)}:${Math.round(point.y / GRID)}`));
	const x = Math.max(1, Math.round(start.x / GRID));
	const y = Math.max(1, Math.round(start.y / GRID));
	let index = 0;
	while (true) {
		const col = x + index % columns;
		const row = y + Math.floor(index / columns);
		if (!occupied.has(`${col}:${row}`)) return { x: col * GRID, y: row * GRID };
		index++;
	};
};

export const writeBlackboard = (key: string, state: BlackboardState) => {
	try {
		Storage.set(key, state, true);
	} catch (error) {
		console.warn('[Blackboard] Could not persist local settings', error);
	};
};

// Match the normal dataview search. ObjectGraph also returns neighbouring link
// targets, which must not populate the collection/query's Blackboard drawer.
export const getBlackboardQuery = (props: I.ViewComponent): Partial<I.SearchSubscribeParam> | null => {
	const { rootId, isCollection, getView, getTarget, getSources, getSearchIds } = props;
	const view = getView();
	const target = getTarget();
	const sources = isCollection ? [] : (getSources?.() || []);
	const searchIds = getSearchIds?.();
	if (!view || (isCollection ? !target?.id : !sources.length) || (searchIds && !searchIds.length)) {
		return null;
	};

	const filters = Dataview.getActiveFilters(view).concat([
		{ relationKey: 'resolvedLayout', condition: I.FilterCondition.NotIn, value: U.Object.excludeFromSet() },
	]);
	if (searchIds) {
		filters.push({ relationKey: 'id', condition: I.FilterCondition.In, value: searchIds });
	};
	const sorts = U.Common.objectCopy(view.sorts || []);
	if (!sorts.length) {
		sorts.push({ relationKey: 'createdDate', type: I.SortType.Desc, includeTime: true });
	};
	return {
		spaceId: S.Common.space,
		collectionId: isCollection ? target.id : '',
		sources,
		filters: Dataview.getFilteredFilters(filters).map(it => Dataview.filterMapper({ ...it, includeTime: false }, { rootId })),
		sorts: Dataview.getFilteredSorts(sorts).map(it => Dataview.sortMapper(it)),
		keys: J.Relation.default,
		limit: 0,
		noDeps: true,
	};
};
