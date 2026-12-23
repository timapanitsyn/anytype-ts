import * as I from 'Interface';
import type { BlackboardPoint } from './model';
import { Route, SIDES, MIN_WIDTH, MIN_CARD_HEIGHT, edgeKey, cardRect } from './geometry';
import { canUpdateLinks, canWriteBlackboardView, getBlackboardConnectionProperty } from './links';

const PREFIX = 'blackboardGeometryBoard';

export const getBlackboardGeometryProperty = (rootId: string, blockId: string, viewId: string): string => (
	`${PREFIX}${getBlackboardConnectionProperty(rootId, blockId, viewId).slice(-40)}`
);

export const isBlackboardGeometryKey = (key: string): boolean => /^blackboardGeometryBoard[0-9a-f]{40}$/.test(key);

export const isBlackboardGeometryRelation = (relation: any, spaceId: string, key: string): boolean => Boolean(
	isBlackboardGeometryKey(key) && relation?.id && !relation._empty_ && !relation.isDeleted && !relation.isArchived &&
	!relation.isHidden && !(relation.isReadonlyValue ?? relation.relationReadonlyValue) &&
	relation.spaceId === spaceId && relation.relationKey === key && relation.layout === I.ObjectLayout.Relation &&
	(relation.format ?? relation.relationFormat) === I.RelationType.LongText &&
	Number(relation.maxCount ?? relation.relationMaxCount ?? 0) === 0 &&
	!Relation.getArrayValue(relation.objectTypes ?? relation.relationFormatObjectTypes).length
);

/** Read-only discovery. Opening a board must never create a property. */
export const getBlackboardGeometryKey = (spaceId: string, key: string): string => {
	if (!isBlackboardGeometryKey(key)) return '';
	const direct = S.Record.getRelationByKey(key);
	const relation = direct?.spaceId === spaceId ? direct : S.Record.getRelations().find(it => it.relationKey === key && it.spaceId === spaceId);
	return isBlackboardGeometryRelation(relation, spaceId, key) ? key : '';
};

export interface BlackboardGeometry {
	version: 1;
	position: BlackboardPoint | null;
	routes: Record<string, Route>;
};

export interface BlackboardGeometryPatch {
	position?: BlackboardPoint | null;
	expectedPosition?: BlackboardPoint | null;
	routes?: Record<string, Route | null>;
};

export function sameBlackboardPosition (a: BlackboardPoint | null | undefined, b: BlackboardPoint | null | undefined): boolean {
	if (!a || !b) return !a && !b;
	const first = cardRect(a);
	const second = cardRect(b);
	return first.x === second.x && first.y === second.y && first.width === second.width && first.height === second.height;
};

const isMap = (value: any): boolean => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const absent = (value: any): boolean => value == null || value === '';

function parsePosition (value: any): BlackboardPoint | null | undefined {
	if (value === null) return null;
	if (!isMap(value) || !Number.isFinite(value.x) || !Number.isFinite(value.y)) return undefined;
	const position: BlackboardPoint = { x: value.x, y: value.y };
	if (value.width !== undefined) {
		if (!Number.isFinite(value.width)) return undefined;
		position.width = Math.max(MIN_WIDTH, value.width);
	};
	if (value.height !== undefined) {
		if (!Number.isFinite(value.height)) return undefined;
		position.height = Math.max(MIN_CARD_HEIGHT, value.height);
	};
	return position;
};

function isOutgoingKey (key: string, recordId: string): boolean {
	try {
		const pair = JSON.parse(key);
		return Array.isArray(pair) && pair.length === 2 && pair[0] === recordId && typeof pair[1] === 'string' &&
			Boolean(pair[1]) && pair[1] !== recordId && edgeKey(pair[0], pair[1]) === key;
	} catch {
		return false;
	};
};

const parseRoute = (value: any): Route | null => value && SIDES.includes(value.from) && SIDES.includes(value.to) ? { from: value.from, to: value.to } : null;

export function readBlackboardGeometry (record: any, key: string): BlackboardGeometry | null {
	if (!isBlackboardGeometryKey(key) || !record?.id || typeof record[key] !== 'string' || absent(record[key])) return null;
	try {
		const value = JSON.parse(record[key]);
		if (!isMap(value) || value.version !== 1 || !isMap(value.routes)) return null;
		const position = parsePosition(value.position);
		if (position === undefined) return null;
		const routes: Record<string, Route> = Object.create(null);
		for (const [ key, raw ] of Object.entries(value.routes)) {
			const route = parseRoute(raw);
			if (!route || !isOutgoingKey(key, record.id)) return null;
			routes[key] = route;
		};
		return { version: 1, position, routes };
	} catch {
		return null;
	};
};

export function blackboardGeometrySnapshot (records: any[], key: string) {
	const positions: Record<string, BlackboardPoint> = Object.create(null);
	const routes: Record<string, Route> = Object.create(null);
	for (const record of records) {
		const value = readBlackboardGeometry(record, key);
		if (!value) continue;
		if (value.position) positions[record.id] = value.position;
		Object.assign(routes, value.routes);
	};
	return { positions, routes };
};

interface GeometryUpdate {
	rootId: string;
	blockId?: string;
	viewId?: string;
	subId: string;
	recordId: string;
	geometryKey: string;
	patch: BlackboardGeometryPatch;
	readonly?: boolean;
	spaceId?: string;
	viewName?: string;
	onlyIfAbsent?: boolean;
};

function mergeGeometry (recordId: string, current: BlackboardGeometry, patch: BlackboardGeometryPatch): BlackboardGeometry | null {
	const position = patch.position === undefined ? current.position : parsePosition(patch.position);
	if (position === undefined) return null;
	const routes = { ...current.routes };
	for (const [ key, raw ] of Object.entries(patch.routes || {})) {
		if (!isOutgoingKey(key, recordId)) return null;
		if (raw === null) {
			delete routes[key];
		} else {
			const route = parseRoute(raw);
			if (!route) return null;
			routes[key] = route;
		};
	};
	return { version: 1, position, routes };
};

function lookup (spaceId: string, key: string, value: string, keys: string[]): Promise<any[]> {
	const filters = [ { relationKey: key, condition: I.FilterCondition.Equal, value } ] as I.Filter[];
	// Heart excludes archived and deleted objects by default. A reserved key must
	// still detect these definitions so a late write cannot recreate them.
	if (key === 'relationKey') filters.push(
		{ relationKey: 'isArchived', condition: I.FilterCondition.None, value: null },
		{ relationKey: 'isDeleted', condition: I.FilterCondition.None, value: null },
	);
	return new Promise((resolve, reject) => {
		C.ObjectSearch(spaceId, filters, [], keys, '', 0, 2, message => {
			if (message.error?.code) reject(new Error(message.error.description));
			else resolve(message.records || []);
		});
	});
};

const relationTasks = new Map<string, Promise<any>>();
const cardTasks = new Map<string, Promise<boolean>>();
const MAX_ACTIVE_WRITES = 8;
const waitingWrites: (() => void)[] = [];
let activeWrites = 0;

async function limitGeometryWrites (run: () => Promise<boolean>): Promise<boolean> {
	if (activeWrites >= MAX_ACTIVE_WRITES) await new Promise<void>(resolve => waitingWrites.push(resolve));
	else activeWrites++;
	try {
		return await run();
	} finally {
		const next = waitingWrites.shift();
		if (next) next();
		else activeWrites--;
	};
};

async function ensureRelation (spaceId: string, key: string, viewName = '', canWrite: () => boolean): Promise<any> {
	const lock = JSON.stringify([ spaceId, key ]);
	const pending = relationTasks.get(lock);
	if (pending) return pending;
	const task = (async () => {
		const read = () => lookup(spaceId, 'relationKey', key, J.Relation.relation);
		let records = await read();
		if (!records.length) {
			if (!canWrite()) return null;
			const suffix = key.slice(-40, -34);
			const name = `Blackboard geometry · ${viewName.trim() ? `${viewName.trim()} (${suffix})` : suffix}`;
			await new Promise<void>(resolve => {
				C.ObjectCreateRelation({ name, relationKey: key, relationFormat: I.RelationType.LongText, relationMaxCount: 0, relationFormatObjectTypes: [] }, spaceId, () => resolve());
			});
			// Validate the indexed object even if the create RPC raced with another client.
			records = await read();
		};
		const relation = records.length === 1 ? records[0] : null;
		if (!isBlackboardGeometryRelation(relation, spaceId, key)) return null;
		S.Detail.update(U.Subscription.spaceSubId(J.Constant.subId.relation, spaceId), { id: relation.id, details: relation }, false);
		return relation;
	})();
	relationTasks.set(lock, task);
	try {
		return await task;
	} finally {
		relationTasks.delete(lock);
	};
};

function viewExists (params: GeometryUpdate, spaceId: string): boolean {
	if (!params.blockId && !params.viewId) return true;
	return Boolean(params.blockId && params.viewId &&
		params.geometryKey === getBlackboardGeometryProperty(params.rootId, params.blockId, params.viewId) &&
		canWriteBlackboardView({ ...params, blockId: params.blockId, spaceId }));
};

async function applyUpdate (params: GeometryUpdate, spaceId: string): Promise<boolean> {
	const { recordId, geometryKey: key, subId, readonly, patch, onlyIfAbsent, viewName } = params;
	const read = async () => {
		const records = await lookup(spaceId, 'id', recordId, [ ...new Set([ ...J.Relation.default, key ]) ]);
		const source = records.length === 1 && records[0].id === recordId ? records[0] : null;
		return source?.spaceId === spaceId && canUpdateLinks(readonly, source) ? source : null;
	};
	const empty: BlackboardGeometry = { version: 1, position: null, routes: {} };
	if (!mergeGeometry(recordId, empty, patch)) return false;
	const canWrite = () => viewExists(params, spaceId) && U.Space.canMyParticipantWrite(spaceId);
	if (!canWrite()) return false;
	const initial = await read();
	if (!initial || (!absent(initial[key]) && !readBlackboardGeometry(initial, key)) || !await ensureRelation(spaceId, key, viewName, canWrite)) return false;
	// Read after property creation and inside the per-card queue, preserving other routes and position.
	const source = await read();
	if (!source || !canWrite()) return false;
	const current = readBlackboardGeometry(source, key);
	if (!current && !absent(source[key])) return false;
	if (current && onlyIfAbsent) return true;
	// A move or removal may have happened on another device after the gesture
	// began. Never recreate a remote tombstone or overwrite a newer rectangle.
	if (patch.expectedPosition !== undefined && !sameBlackboardPosition(current?.position, patch.expectedPosition)) return false;
	const next = mergeGeometry(recordId, current || empty, patch);
	if (!next) return false;
	const value = JSON.stringify(next);
	if (current && JSON.stringify(current) === value) return true;
	const success = await new Promise<boolean>(resolve => {
		C.ObjectListSetDetails([ recordId ], [ { key, value } ], message => resolve(!message.error?.code));
	});
	if (!success) return false;
	const latest = await read();
	const actual = readBlackboardGeometry(latest, key);
	if (!actual) return false;
	const expected = mergeGeometry(recordId, actual, patch);
	// Readback may include additional remote changes. Confirm this patch without requiring full equality with the old snapshot.
	if (JSON.stringify(actual) !== JSON.stringify(expected)) return false;
	const cached = S.Detail.get(subId, recordId);
	if (cached?.id === recordId && !cached._empty_ && (absent(cached[key]) || cached[key] === source[key] || cached[key] === value)) {
		S.Detail.update(subId, { id: recordId, details: { [key]: latest[key] } }, false);
	};
	return true;
};

/** Coordinate the same card between renderer windows sharing an origin/profile. */
async function withCardLock (key: string, run: () => Promise<boolean>): Promise<boolean> {
	const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
	if (!locks?.request) return run();
	let entered = false;
	try {
		return await locks.request(`blackboard-geometry:${key}`, () => {
			entered = true;
			return run();
		});
	} catch (error) {
		// A renderer without Web Locks access still has its local queue. Avoid
		// retrying an interaction if its callback already began a native write.
		if (!entered && [ 'SecurityError', 'NotSupportedError' ].includes(error?.name)) return run();
		throw error;
	};
};

/** Serialize local patches to a card and merge only the fields changed by the interaction. */
export function updateBlackboardGeometry (params: GeometryUpdate): Promise<boolean> {
	const record = S.Detail.get(params.subId, params.recordId);
	const spaceId = params.spaceId || record?.spaceId || S.Detail.get(params.rootId, params.rootId)?.spaceId;
	if (!spaceId || params.readonly || !params.recordId || !isBlackboardGeometryKey(params.geometryKey) || !viewExists(params, spaceId) ||
		!U.Space.canMyParticipantWrite(spaceId) || (!params.spaceId && !canUpdateLinks(params.readonly, record))) return Promise.resolve(false);
	if (params.patch.position === undefined && !Object.keys(params.patch.routes || {}).length) return Promise.resolve(true);
	const lock = JSON.stringify([ spaceId, params.recordId ]);
	const previous = cardTasks.get(lock) || Promise.resolve(true);
	const task = previous.then(() => withCardLock(lock, () => limitGeometryWrites(() => applyUpdate(params, spaceId)))).catch(error => {
		console.warn('[Blackboard] Could not update geometry', error);
		return false;
	});
	cardTasks.set(lock, task);
	void task.finally(() => { if (cardTasks.get(lock) === task) cardTasks.delete(lock); });
	return task;
};
