import { afterEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import { edgeKey } from './geometry';
import { getBlackboardConnectionProperty } from './links';
import { blackboardGeometrySnapshot, getBlackboardGeometryKey, getBlackboardGeometryProperty, isBlackboardGeometryRelation, readBlackboardGeometry, updateBlackboardGeometry } from './sharedGeometry';

const geometryKey = getBlackboardGeometryProperty('root', 'block', 'view');
const relation = { id: 'geometry', spaceId: 'space', layout: I.ObjectLayout.Relation, relationKey: geometryKey, relationFormat: I.RelationType.LongText, relationMaxCount: 0, relationFormatObjectTypes: [] };
const firstRoute = edgeKey('a', 'b');
const secondRoute = edgeKey('a', 'c');
const params = { rootId: 'root', subId: 'sub', recordId: 'a', geometryKey };
const rect = { x: 10, y: -20, width: 200, height: 100 };
const encode = (position = rect, routes = {}) => JSON.stringify({ version: 1, position, routes });

function setup (existing: any = relation) {
	const records = new Map<string, any>([[ 'a', { id: 'a', spaceId: 'space', restrictions: [], project: 'keep' } ], [ 'b', { id: 'b', spaceId: 'space', restrictions: [] } ]]);
	const subscribed = new Map([...records].map(([ id, record ]) => [ id, { ...record } ]));
	const stored = new Map<string, any>();
	if (existing) stored.set(existing.relationKey, existing);
	vi.stubGlobal('S', {
		Record: { getRelationByKey: (key: string) => stored.get(key), getRelations: () => [ ...stored.values() ], getView: () => ({ id: 'view' }) },
		Detail: {
			get: (_subId: string, id: string) => subscribed.get(id),
			update: (subId: string, item: any) => {
				if (subId === 'relations') stored.set(item.details.relationKey, item.details);
				else Object.assign(subscribed.get(item.id), item.details);
			},
		},
		Block: { checkFlags: () => true, isAllowed: (restrictions: number[], flags: number[]) => !flags.some(flag => (restrictions || []).includes(flag)) },
	});
	vi.stubGlobal('U', { Space: { canMyParticipantWrite: () => true }, Subscription: { spaceSubId: () => 'relations' } });
	vi.stubGlobal('J', { Relation: { default: [ 'id', 'spaceId', 'restrictions' ], relation: [ 'id', 'relationKey' ] }, Constant: { subId: { relation: 'relation' } } });
	vi.stubGlobal('Relation', { getArrayValue: value => value ? [ value ].flat() : [] });
	const search = vi.fn((...args) => {
		const filter = args[1][0];
		let record = filter.relationKey === 'id' ? records.get(filter.value) : stored.get(filter.value);
		if (record?.isArchived && !args[1].some(it => it.relationKey === 'isArchived')) record = null;
		if (record?.isDeleted && !args[1].some(it => it.relationKey === 'isDeleted')) record = null;
		args[args.length - 1]({ records: record ? [ { ...record } ] : [] });
	});
	const create = vi.fn((...args) => {
		const details = { ...relation, ...args[0], id: `geometry-${args[0].relationKey}` };
		stored.set(details.relationKey, details);
		args[args.length - 1]({ details });
	});
	const write = vi.fn((...args) => {
		for (const id of args[0]) for (const { key, value } of args[1]) records.get(id)[key] = value;
		args[args.length - 1]({ error: { code: 0 } });
	});
	vi.stubGlobal('C', { ObjectSearch: search, ObjectCreateRelation: create, ObjectListSetDetails: write });
	return { records, subscribed, stored, create, search, write };
};

afterEach(() => vi.unstubAllGlobals());

describe('Blackboard shared card geometry', () => {
	it('has board-specific deterministic keys with the same digest as the links', () => {
		expect(geometryKey).toMatch(/^blackboardGeometryBoard[0-9a-f]{40}$/);
		expect(geometryKey.slice(-40)).toBe(getBlackboardConnectionProperty('root', 'block', 'view').slice(-40));
		expect(geometryKey).not.toBe(getBlackboardGeometryProperty('root', 'block', 'view-two'));
	});
	it('validates the dedicated exact LongText property and never creates it on read', () => {
		const { create } = setup(null);
		expect(getBlackboardGeometryKey('space', geometryKey)).toBe('');
		expect(create).not.toHaveBeenCalled();
		expect(isBlackboardGeometryRelation(relation, 'space', geometryKey)).toBe(true);
		for (const override of [ { relationFormat: I.RelationType.ShortText }, { layout: I.ObjectLayout.Page }, { relationMaxCount: 1 }, { spaceId: 'other' }, { isArchived: true }, { relationReadonlyValue: true }, { relationKey: 'other' }, { relationFormatObjectTypes: [ 'type' ] } ]) {
			expect(isBlackboardGeometryRelation({ ...relation, ...override }, 'space', geometryKey)).toBe(false);
		};
	});

	it('rejects a stale drag when the card was remotely unplaced or resized', async () => {
		const { records, write } = setup();
		const move = { ...rect, x: 500 };
		records.get('a')[geometryKey] = encode(null);
		expect(await updateBlackboardGeometry({ ...params, patch: { position: move, expectedPosition: rect } })).toBe(false);
		expect(readBlackboardGeometry(records.get('a'), geometryKey)?.position).toBeNull();
		const resized = { ...rect, width: 400 };
		records.get('a')[geometryKey] = encode(resized);
		expect(await updateBlackboardGeometry({ ...params, patch: { position: move, expectedPosition: rect } })).toBe(false);
		expect(readBlackboardGeometry(records.get('a'), geometryKey)?.position).toEqual(resized);
		expect(write).not.toHaveBeenCalled();
		expect(await updateBlackboardGeometry({ ...params, patch: { position: { ...resized, x: 500 }, expectedPosition: resized } })).toBe(true);
		expect(readBlackboardGeometry(records.get('a'), geometryKey)?.position).toEqual({ ...resized, x: 500 });
	});
	it('reads positions and only valid outgoing routes and recognizes explicit null', () => {
		const record = { id: 'a', [geometryKey]: encode(rect, { [firstRoute]: { from: 'left', to: 'right' } }) };
		const removed = { id: 'b', [geometryKey]: encode(null, { [edgeKey('b', 'c')]: { from: 'top', to: 'bottom' } }) };
		expect(blackboardGeometrySnapshot([ record, removed, { id: 'c', [geometryKey]: 'broken' } ], geometryKey)).toEqual({ positions: { a: rect }, routes: { [firstRoute]: { from: 'left', to: 'right' }, [edgeKey('b', 'c')]: { from: 'top', to: 'bottom' } } });
		expect(readBlackboardGeometry({ ...record, [geometryKey]: encode(rect, { [edgeKey('b', 'a')]: { from: 'left', to: 'right' } }) }, geometryKey)).toBeNull();
		expect(readBlackboardGeometry({ ...record, [geometryKey]: '{"version":2,"position":null,"routes":{}}' }, geometryKey)).toBeNull();
		expect(readBlackboardGeometry(removed, geometryKey).position).toBeNull();
	});
	it('creates the relation idempotently and writes only the selected source card', async () => {
		const { records, create, write, subscribed } = setup(null);
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect } })).toBe(true);
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect } })).toBe(true);
		expect(create).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledExactlyOnceWith([ 'a' ], [ { key: geometryKey, value: encode(rect) } ], expect.any(Function));
		expect(records.get('a').project).toBe('keep');
		expect(records.get('b')[geometryKey]).toBeUndefined();
		expect(subscribed.get('a')[geometryKey]).toBe(encode(rect));
	});
	it('serializes patches to a card and merges fresh position and individual routes', async () => {
		const { records } = setup();
		records.get('a')[geometryKey] = encode(rect, { [firstRoute]: { from: 'left', to: 'right' } });
		const position = { ...rect, x: 100 };
		const route = { from: 'top', to: 'bottom' } as const;
		expect(await Promise.all([
			updateBlackboardGeometry({ ...params, patch: { position } }),
			updateBlackboardGeometry({ ...params, patch: { routes: { [secondRoute]: route } } }),
			updateBlackboardGeometry({ ...params, patch: { routes: { [firstRoute]: null } } }),
		])).toEqual([ true, true, true ]);
		expect(readBlackboardGeometry(records.get('a'), geometryKey)).toEqual({ version: 1, position, routes: { [secondRoute]: route } });
	});
	it('keeps outgoing geometry on removal and prevents bootstrap restoring it', async () => {
		const { records, write } = setup();
		const route = { from: 'top', to: 'bottom' } as const;
		records.get('a')[geometryKey] = encode(rect, { [firstRoute]: route });
		expect(await updateBlackboardGeometry({ ...params, patch: { position: null } })).toBe(true);
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect }, onlyIfAbsent: true })).toBe(true);
		expect(readBlackboardGeometry(records.get('a'), geometryKey)).toEqual({ version: 1, position: null, routes: { [firstRoute]: route } });
		expect(write).toHaveBeenCalledTimes(1);
	});
	it('rejects stale permissions, malformed values, archived and conflicting relation definitions', async () => {
		const { records, stored, create, write } = setup();
		const update = () => updateBlackboardGeometry({ ...params, patch: { position: rect } });
		records.get('a').restrictions = [ I.RestrictionObject.Details ];
		expect(await update()).toBe(false);
		records.get('a').restrictions = [];
		records.get('a')[geometryKey] = 'malformed';
		expect(await update()).toBe(false);
		expect(records.get('a')[geometryKey]).toBe('malformed');
		delete records.get('a')[geometryKey];
		stored.set(geometryKey, { ...relation, isArchived: true });
		expect(await update()).toBe(false);
		stored.set(geometryKey, { ...relation, relationFormat: I.RelationType.ShortText });
		expect(await update()).toBe(false);
		expect(write).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
	});
	it('reports readback conflicts and permits a later retry after failure', async () => {
		const { write } = setup();
		write.mockImplementationOnce((...args) => args[args.length - 1]({ error: { code: 0 } }));
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect } })).toBe(false);
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect } })).toBe(true);
	});
	it('refuses late creation or card writes after the board view disappears', async () => {
		const { search, create, write } = setup(null);
		const active = { ...params, blockId: 'block', viewId: 'view', patch: { position: rect } };
		const perform = search.getMockImplementation();
		search.mockImplementationOnce((...args) => {
			perform(...args);
			vi.spyOn(S.Record, 'getView').mockReturnValue(undefined);
		});
		expect(await updateBlackboardGeometry(active)).toBe(false);
		expect(await updateBlackboardGeometry(active)).toBe(false);
		expect(create).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	});
	it('coordinates writes and readback with a stable Web Lock for the card', async () => {
		const { search, write } = setup();
		let held = false;
		const request = vi.fn(async (_key: string, run: () => Promise<boolean>) => {
			expect(held).toBe(false);
			held = true;
			try { return await run(); } finally { held = false; };
		});
		vi.stubGlobal('navigator', { locks: { request } });
		const read = search.getMockImplementation();
		search.mockImplementation((...args) => { expect(held).toBe(true); read(...args); });
		const set = write.getMockImplementation();
		write.mockImplementation((...args) => { expect(held).toBe(true); set(...args); });
		const anotherPosition = { ...rect, x: 30 };
		expect(await Promise.all([
			updateBlackboardGeometry({ ...params, patch: { position: rect } }),
			updateBlackboardGeometry({ ...params, patch: { position: anotherPosition } }),
		])).toEqual([ true, true ]);
		expect(request.mock.calls.map(it => it[0])).toEqual([ 'blackboard-geometry:["space","a"]', 'blackboard-geometry:["space","a"]' ]);
	});
	it('falls back to its renderer queue when Web Locks access is unavailable', async () => {
		const { write } = setup();
		const request = vi.fn().mockRejectedValue(Object.assign(new Error('Web Locks unavailable'), { name: 'SecurityError' }));
		vi.stubGlobal('navigator', { locks: { request } });
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect } })).toBe(true);
		expect(request).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledTimes(1);
	});
	it('merges readback into the subscribed card without replacing its other details or newer geometry', async () => {
		const { subscribed, write } = setup();
		const set = write.getMockImplementation();
		write.mockImplementationOnce((...args) => {
			subscribed.get('a').project = 'new-project';
			set(...args);
		});
		expect(await updateBlackboardGeometry({ ...params, patch: { position: rect } })).toBe(true);
		expect(subscribed.get('a')).toMatchObject({ project: 'new-project', [geometryKey]: encode(rect) });
		const newer = encode({ ...rect, x: 999 });
		write.mockImplementationOnce((...args) => {
			subscribed.get('a')[geometryKey] = newer;
			set(...args);
		});
		expect(await updateBlackboardGeometry({ ...params, patch: { position: { ...rect, x: 50 } } })).toBe(true);
		expect(subscribed.get('a')[geometryKey]).toBe(newer);
		expect(subscribed.get('a').project).toBe('new-project');
	});
});
