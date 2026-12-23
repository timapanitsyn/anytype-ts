import * as I from 'Interface';
import Storage from 'Lib/storage';
import { getCardColorOptions, withCardColorKey } from 'Lib/cardColor';
import { Camera, Route, SIDES, clampZoom, MIN_WIDTH, MIN_CARD_HEIGHT } from './geometry';

export const DEFAULT_HEIGHT = 500;
export const MIN_HEIGHT = 200;
export const MAX_HEIGHT = 1600;

export interface BlackboardPoint {
	x: number;
	y: number;
	width?: number;
	height?: number;
};

export interface BlackboardState {
	enabled: boolean;
	height: number;
	positions: Record<string, BlackboardPoint>;
	camera?: Camera;
	routes?: Record<string, Route>;
	relationKeys?: string[];
	nextKey?: string;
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
	const positions: BlackboardState["positions"] = Object.create(null);
	for (const [ id, point ] of Object.entries(stored?.positions || {})) {
		if (Number.isFinite(point?.x) && Number.isFinite(point?.y)) {
			positions[id] = { x: point.x, y: point.y };
			if (Number.isFinite(point.width)) positions[id].width = Math.max(MIN_WIDTH, point.width);
			if (Number.isFinite(point.height)) positions[id].height = Math.max(MIN_CARD_HEIGHT, point.height);
		};
	};
	const optional: Partial<BlackboardState> = {};
	const camera = stored?.camera;
	if (camera && [ camera.x, camera.y, camera.zoom ].every(Number.isFinite)) {
		optional.camera = { x: camera.x, y: camera.y, zoom: clampZoom(camera.zoom) };
	};
	if (stored?.routes) {
		optional.routes = Object.fromEntries(Object.entries(stored.routes).filter(([ , route ]) => route && SIDES.includes(route.from) && SIDES.includes(route.to)));
	};
	if (Array.isArray(stored?.relationKeys)) optional.relationKeys = stored.relationKeys.filter(key => typeof key === 'string');
	if (typeof stored?.nextKey === 'string') optional.nextKey = stored.nextKey;
	return {
		...optional,
		enabled: stored?.enabled === true,
		height: Number.isFinite(stored?.height) ? clampHeight(stored.height) : DEFAULT_HEIGHT,
		positions,
	};
};

export const writeBlackboard = (key: string, state: BlackboardState) => {
	try {
		Storage.set(key, state, true);
	} catch (error) {
		console.warn('[Blackboard] Could not persist local settings', error);
	};
};

export const getBlackboardCardKeys = (props: I.ViewComponent, relationKeys: string[], nextKey: string, preferredColor: string) => {
	const colorRelationKey = preferredColor && getCardColorOptions(props.rootId, props.block.id, props.getTarget()?.id).some(it => it.id === preferredColor) ? preferredColor : '';
	const keys = [ ...new Set([ ...J.Relation.default, ...relationKeys, ...(nextKey ? [ nextKey ] : []) ]) ];
	return { colorRelationKey, keys: withCardColorKey(keys, colorRelationKey) };
};

// Match the normal dataview search. ObjectGraph also returns neighbouring link
// targets, which must not populate the collection/query's Blackboard drawer.
export const getBlackboardQuery = (props: I.ViewComponent, relationKeys: string[] = []): Partial<I.SearchSubscribeParam> | null => {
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
		keys: [ ...new Set([ ...J.Relation.default, ...relationKeys ]) ],
		limit: 0,
		// Native object and file cells need the detail records of their referenced objects.
		// The drawer uses S.Record's matching record IDs, which exclude dependencies.
		noDeps: false,
	};
};
