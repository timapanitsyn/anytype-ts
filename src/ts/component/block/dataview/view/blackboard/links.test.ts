import { afterEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import { BLACKBOARD_LINK_KEY, canUpdateLinks, getBlackboardConnectionProperty, getBlackboardLinkKey, getLinks, isBlackboardLinkRelation, linkOperation, updateLink } from './links';

const relation = { id: 'property', spaceId: 'space', relationFormat: I.RelationType.Object, relationKey: BLACKBOARD_LINK_KEY, relationMaxCount: 0, relationFormatObjectTypes: [] };
const source = { id: 'a', spaceId: 'space', type: 'task', [BLACKBOARD_LINK_KEY]: [ 'outside-filter' ], project: [ 'existing-project' ], restrictions: [] };
const target = { id: 'b', spaceId: 'space', type: 'customer' };
const params = { rootId: 'root', blockId: 'block', subId: 'subscription', recordId: 'a', targetId: 'b', add: true };

function setup (existing: any = relation) {
	const records = new Map<string, any>([[ 'a', { ...source } ], [ 'b', target ]]);
	const stored = new Map<string, any>();
	if (existing) stored.set(existing.relationKey, existing);
	const toastShow = vi.fn();
	vi.stubGlobal('S', {
		Record: { getRelationByKey: (key: string) => stored.get(key), getRelations: () => [ ...stored.values() ] },
		Detail: { get: (_subId: string, id: string) => records.get(id), update: (_subId: string, item: any) => { stored.set(item.details.relationKey, item.details); } },
		Block: { isAllowed: (restrictions: number[], flags: number[]) => !flags.some(flag => (restrictions || []).includes(flag)) },
	});
	vi.stubGlobal('U', { Space: { canMyParticipantWrite: () => true }, Subscription: { spaceSubId: () => 'relation-space' } });
	vi.stubGlobal('J', { Relation: { default: [ 'id', 'type', 'spaceId' ], relation: [ 'id', 'relationKey' ] }, Constant: { subId: { relation: 'relation' } } });
	vi.stubGlobal('Relation', { getArrayValue: value => value ? [ value ].flat() : [] });
	vi.stubGlobal('translate', key => key);
	vi.stubGlobal('Preview', { toastShow });
	const search = vi.fn((...args) => {
		const filter = args[1][0];
		args[args.length - 1]({ records: filter.relationKey == 'id' ? filter.value.map(id => records.get(id)).filter(Boolean) : stored.has(filter.value) ? [ stored.get(filter.value) ] : [] });
	});
	const create = vi.fn((...args) => {
		const details = { ...relation, ...args[0], id: `property-${args[0].relationKey}` };
		stored.set(details.relationKey, details);
		args[args.length - 1]({ details });
	});
	const modify = vi.fn((...args) => {
		for (const id of args[0]) {
			const record = records.get(id);
			for (const operation of args[1]) {
				const values = new Set([ ...getLinks(record, operation.relationKey), ...operation.add || [] ]);
				for (const removed of operation.remove || []) values.delete(removed);
				record[operation.relationKey] = [ ...values ];
			};
		};
		args[args.length - 1]({ error: { code: 0 } });
	});
	vi.stubGlobal('C', { ObjectSearch: search, ObjectCreateRelation: create, ObjectListModifyDetailValues: modify });
	return { records, stored, search, create, modify, toastShow };
};

afterEach(() => vi.unstubAllGlobals());

describe('Blackboard relation links', () => {
	it('only accepts the dedicated unlimited and unrestricted Object property from the space', () => {
		setup();
		expect(isBlackboardLinkRelation(relation, 'space')).toBe(true);
		expect(isBlackboardLinkRelation(relation, 'other-space')).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationKey: 'project' }, 'space')).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationMaxCount: 1 }, 'space')).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationMaxCount: 2 }, 'space')).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationFormatObjectTypes: [ 'task' ] }, 'space')).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationReadonlyValue: true }, 'space')).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationFormat: I.RelationType.Select }, 'space')).toBe(false);
	});
	it('keeps outgoing edges by ID and rejects invalid mutations', () => {
		expect(getLinks(source, BLACKBOARD_LINK_KEY)).toEqual([ 'outside-filter' ]);
		expect(linkOperation(BLACKBOARD_LINK_KEY, [], 'a', 'a', true)).toBeNull();
		expect(linkOperation(BLACKBOARD_LINK_KEY, [ 'b' ], 'a', 'b', true)).toEqual({});
		expect(linkOperation(BLACKBOARD_LINK_KEY, [ 'c', 'd' ], 'a', 'b', true, 2)).toBeNull();
		expect(linkOperation(BLACKBOARD_LINK_KEY, [ 'outside-filter', 'b' ], 'a', 'b', false)).toEqual({ relationKey: BLACKBOARD_LINK_KEY, remove: [ 'b' ] });
	});
	it('discovers no property before first connection and creates the dedicated relation only on an intentional write', () => {
		const { create, modify, records } = setup(null);
		expect(getBlackboardLinkKey('space')).toBe('');
		expect(canUpdateLinks(false, source)).toBe(true);
		expect(create).not.toHaveBeenCalled();
		const callback = vi.fn();
		updateLink(params, callback);
		expect(create).toHaveBeenCalledWith({ name: 'Blackboard connections', relationKey: BLACKBOARD_LINK_KEY,
			relationFormat: I.RelationType.Object, relationFormatObjectTypes: [], relationMaxCount: 0 }, 'space', expect.any(Function));
		expect(getBlackboardLinkKey('space')).toBe(BLACKBOARD_LINK_KEY);
		expect(modify).toHaveBeenCalledWith([ 'a' ], [ { relationKey: BLACKBOARD_LINK_KEY, add: [ 'b' ] } ], expect.any(Function));
		expect(records.get('a')[BLACKBOARD_LINK_KEY]).toEqual([ 'outside-filter', 'b' ]);
		expect(records.get('a').project).toEqual([ 'existing-project' ]);
		expect(callback).toHaveBeenCalledWith(true, BLACKBOARD_LINK_KEY);
		updateLink({ ...params, add: false }, callback);
		expect(create).toHaveBeenCalledTimes(1);
		expect(records.get('a')[BLACKBOARD_LINK_KEY]).toEqual([ 'outside-filter' ]);
	});
	it('uses fresh source data and atomic deltas without replacing concurrent and off-board values', () => {
		const { records, search, create, modify } = setup();
		const callback = vi.fn();
		const apply = modify.getMockImplementation();
		modify.mockImplementationOnce((...args) => {
			records.get('a')[BLACKBOARD_LINK_KEY] = [ 'outside-filter', 'remote-add' ];
			apply(...args);
		});
		updateLink(params, callback);
		expect(search).toHaveBeenCalledTimes(3);
		expect(create).not.toHaveBeenCalled();
		expect(modify).toHaveBeenCalledWith([ 'a' ], [ { relationKey: BLACKBOARD_LINK_KEY, add: [ 'b' ] } ], expect.any(Function));
		expect(records.get('a')[BLACKBOARD_LINK_KEY]).toEqual([ 'outside-filter', 'remote-add', 'b' ]);
		expect(callback).toHaveBeenCalledWith(true, BLACKBOARD_LINK_KEY);
	});
	it('keeps Shared and two board-specific properties independent, with lazy creation and scoped removal', () => {
		const { records, stored, create, modify } = setup();
		const shared = getBlackboardConnectionProperty('shared', 'root', 'block', 'view-one');
		const boardOne = getBlackboardConnectionProperty('board', 'root', 'block', 'view-one');
		const boardTwo = getBlackboardConnectionProperty('board', 'root', 'block', 'view-two');
		expect(shared).toBe(BLACKBOARD_LINK_KEY);
		expect(boardOne).toMatch(/^blackboardLinksBoard[0-9a-f]{40}$/);
		expect(boardOne).not.toBe(boardTwo);
		expect(boardOne).not.toBe(getBlackboardConnectionProperty('board', 'other-root', 'block', 'view-one'));
		expect(boardOne).not.toBe(getBlackboardConnectionProperty('board', 'root', 'other-block', 'view-one'));
		expect(getBlackboardLinkKey('space', boardOne)).toBe('');
		expect(getBlackboardLinkKey('space', boardTwo)).toBe('');
		expect(create).not.toHaveBeenCalled();
		const callback = vi.fn();
		updateLink({ ...params, linkKey: boardOne, viewName: 'Tasks' }, callback);
		updateLink({ ...params, linkKey: boardTwo, viewName: 'Tasks' }, callback);
		updateLink({ ...params, linkKey: shared }, callback);
		expect(create).toHaveBeenCalledTimes(2);
		expect(stored.get(boardOne).name).toMatch(/^Blackboard connections · Tasks \([0-9a-f]{6}\)$/);
		expect(stored.get(boardOne).name).not.toBe(stored.get(boardTwo).name);
		expect(records.get('a')[boardOne]).toEqual([ 'b' ]);
		expect(records.get('a')[boardTwo]).toEqual([ 'b' ]);
		expect(records.get('a')[shared]).toEqual([ 'outside-filter', 'b' ]);
		const visible = (mode: 'shared' | 'board', viewId: string) => getLinks(records.get('a'), getBlackboardLinkKey('space', getBlackboardConnectionProperty(mode, 'root', 'block', viewId)));
		expect(visible('board', 'view-one')).toEqual([ 'b' ]);
		expect(visible('shared', 'view-one')).toEqual([ 'outside-filter', 'b' ]);
		updateLink({ ...params, linkKey: boardOne, add: false }, callback);
		expect(modify).toHaveBeenLastCalledWith([ 'a' ], [ { relationKey: boardOne, remove: [ 'b' ] } ], expect.any(Function));
		expect(visible('board', 'view-one')).toEqual([]);
		expect(visible('board', 'view-two')).toEqual([ 'b' ]);
		expect(visible('shared', 'view-one')).toEqual([ 'outside-filter', 'b' ]);
		expect(callback).toHaveBeenLastCalledWith(true, boardOne);
		updateLink({ ...params, linkKey: boardOne, viewName: 'Renamed' }, callback);
		expect(create).toHaveBeenCalledTimes(2);
		expect(stored.get(boardOne).name).toContain('Tasks');
		expect(records.get('a').project).toEqual([ 'existing-project' ]);
	});
	it('rejects an arbitrary relation key and never creates a property when removing a missing board link', () => {
		const { create, modify } = setup();
		const cb = vi.fn();
		updateLink({ ...params, linkKey: 'project' }, cb);
		updateLink({ ...params, add: false, linkKey: getBlackboardConnectionProperty('board', 'root', 'block', 'view') }, cb);
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
		expect(cb.mock.calls).toEqual([ [ false ], [ false ] ]);
	});
	it('reports a conflicting property definition instead of writing to it', () => {
		const { create, modify, toastShow } = setup({ ...relation, relationFormatObjectTypes: [ 'task' ] });
		const callback = vi.fn();
		updateLink(params, callback);
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
		expect(toastShow).toHaveBeenCalledWith({ text: 'blockDataviewBlackboardLinkInvalidProperty' });
		expect(callback).toHaveBeenCalledWith(false);
	});
	it('does not create or write when source details are restricted or targets are unavailable', () => {
		const { records, create, modify } = setup(null);
		const callback = vi.fn();
		records.get('a').restrictions = [ I.RestrictionObject.Details ];
		updateLink(params, callback);
		records.get('a').restrictions = [];
		records.delete('b');
		updateLink(params, callback);
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
		expect(callback).toHaveBeenCalledTimes(2);
		expect(callback).toHaveBeenLastCalledWith(false);
	});
});
