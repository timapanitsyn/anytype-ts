import { afterEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import { BLACKBOARD_LINK_KEY, canUpdateLinks, getBlackboardConnectionProperty, getBlackboardLinkKey, getLinks, isBlackboardLinkRelation, linkOperation, readLegacyLinkRelation, updateLink } from './links';

const boardKey = getBlackboardConnectionProperty('root', 'block', 'view');
const relation = { id: 'property', spaceId: 'space', relationFormat: I.RelationType.Object, relationKey: boardKey, relationMaxCount: 0, relationFormatObjectTypes: [] };
const source = { id: 'a', spaceId: 'space', type: 'task', [boardKey]: [ 'outside-filter' ], [BLACKBOARD_LINK_KEY]: [ 'outside-filter', 'b' ], project: [ 'existing-project' ], restrictions: [] };
const target = { id: 'b', spaceId: 'space', type: 'customer' };
const params = { rootId: 'root', blockId: 'block', viewId: 'view', subId: 'subscription', recordId: 'a', targetId: 'b', add: true, linkKey: boardKey };

function setup (existing: any = relation) {
	const records = new Map<string, any>([[ 'a', { ...source } ], [ 'b', target ]]);
	const stored = new Map<string, any>();
	if (existing) stored.set(existing.relationKey, existing);
	const toastShow = vi.fn();
	vi.stubGlobal('S', {
		Record: { getRelationByKey: (key: string) => stored.get(key), getRelations: () => [ ...stored.values() ], getView: (_rootId: string, _blockId: string, viewId: string) => ({ id: viewId }) },
		Detail: { get: (_subId: string, id: string) => records.get(id), update: (_subId: string, item: any) => { stored.set(item.details.relationKey, item.details); } },
		Block: { getLeaf: () => ({}), checkFlags: () => true, isAllowed: (restrictions: number[], flags: number[]) => !flags.some(flag => (restrictions || []).includes(flag)) },
	});
	vi.stubGlobal('U', { Space: { canMyParticipantWrite: () => true }, Subscription: { spaceSubId: () => 'relation-space' } });
	vi.stubGlobal('J', { Relation: { default: [ 'id', 'type', 'spaceId' ], relation: [ 'id', 'relationKey' ] }, Constant: { subId: { relation: 'relation' } } });
	vi.stubGlobal('Relation', { getArrayValue: value => value ? [ value ].flat() : [] });
	vi.stubGlobal('translate', key => key);
	vi.stubGlobal('Preview', { toastShow });
	const search = vi.fn((...args) => {
		const filter = args[1][0];
		let property = stored.get(filter.value);
		if (property?.isArchived && !args[1].some(it => it.relationKey === 'isArchived')) property = null;
		if (property?.isDeleted && !args[1].some(it => it.relationKey === 'isDeleted')) property = null;
		args[args.length - 1]({ records: filter.relationKey == 'id' ? filter.value.map(id => records.get(id)).filter(Boolean) : property ? [ property ] : [] });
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
		expect(isBlackboardLinkRelation(relation, 'space', boardKey)).toBe(true);
		expect(isBlackboardLinkRelation(relation, 'other-space', boardKey)).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationKey: 'project' }, 'space', boardKey)).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationMaxCount: 1 }, 'space', boardKey)).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationMaxCount: 2 }, 'space', boardKey)).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationFormatObjectTypes: [ 'task' ] }, 'space', boardKey)).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationReadonlyValue: true }, 'space', boardKey)).toBe(false);
		expect(isBlackboardLinkRelation({ ...relation, relationFormat: I.RelationType.Select }, 'space', boardKey)).toBe(false);
	});
	it('keeps outgoing edges by ID and rejects invalid mutations', () => {
		expect(getLinks(source, boardKey)).toEqual([ 'outside-filter' ]);
		expect(linkOperation(boardKey, [], 'a', 'a', true)).toBeNull();
		expect(linkOperation(boardKey, [ 'b' ], 'a', 'b', true)).toEqual({});
		expect(linkOperation(boardKey, [ 'c', 'd' ], 'a', 'b', true, 2)).toBeNull();
		expect(linkOperation(boardKey, [ 'outside-filter', 'b' ], 'a', 'b', false)).toEqual({ relationKey: boardKey, remove: [ 'b' ] });
	});
	it('discovers no property before first connection and creates the dedicated relation only on an intentional write', () => {
		const { create, modify, records } = setup(null);
		expect(getBlackboardLinkKey('space', boardKey)).toBe('');
		expect(canUpdateLinks(false, source)).toBe(true);
		expect(create).not.toHaveBeenCalled();
		const callback = vi.fn();
		updateLink(params, callback);
		expect(create).toHaveBeenCalledWith({ name: 'Blackboard connections · ' + boardKey.slice(-40, -34), relationKey: boardKey,
			relationFormat: I.RelationType.Object, relationFormatObjectTypes: [], relationMaxCount: 0 }, 'space', expect.any(Function));
		expect(getBlackboardLinkKey('space', boardKey)).toBe(boardKey);
		expect(modify).toHaveBeenCalledWith([ 'a' ], [ { relationKey: boardKey, add: [ 'b' ] } ], expect.any(Function));
		expect(records.get('a')[boardKey]).toEqual([ 'outside-filter', 'b' ]);
		expect(records.get('a').project).toEqual([ 'existing-project' ]);
		expect(callback).toHaveBeenCalledWith(true, boardKey);
		updateLink({ ...params, add: false }, callback);
		expect(create).toHaveBeenCalledTimes(1);
		expect(records.get('a')[boardKey]).toEqual([ 'outside-filter' ]);
	});
	it('uses fresh source data and atomic deltas without replacing concurrent and off-board values', () => {
		const { records, search, create, modify } = setup();
		const callback = vi.fn();
		const apply = modify.getMockImplementation();
		modify.mockImplementationOnce((...args) => {
			records.get('a')[boardKey] = [ 'outside-filter', 'remote-add' ];
			apply(...args);
		});
		updateLink(params, callback);
		expect(search).toHaveBeenCalledTimes(3);
		expect(create).not.toHaveBeenCalled();
		expect(modify).toHaveBeenCalledWith([ 'a' ], [ { relationKey: boardKey, add: [ 'b' ] } ], expect.any(Function));
		expect(records.get('a')[boardKey]).toEqual([ 'outside-filter', 'remote-add', 'b' ]);
		expect(callback).toHaveBeenCalledWith(true, boardKey);
	});
	it('preserves legacy shared links and keeps two board-specific properties independent', () => {
		const { records, stored, create, modify } = setup();
		const shared = BLACKBOARD_LINK_KEY;
		const boardOne = getBlackboardConnectionProperty('root', 'block', 'view-one');
		const boardTwo = getBlackboardConnectionProperty('root', 'block', 'view-two');
		expect(shared).toBe(BLACKBOARD_LINK_KEY);
		expect(boardOne).toMatch(/^blackboardLinksBoard[0-9a-f]{40}$/);
		expect(boardOne).not.toBe(boardTwo);
		expect(boardOne).not.toBe(getBlackboardConnectionProperty('other-root', 'block', 'view-one'));
		expect(boardOne).not.toBe(getBlackboardConnectionProperty('root', 'other-block', 'view-one'));
		expect(getBlackboardLinkKey('space', boardOne)).toBe('');
		expect(getBlackboardLinkKey('space', boardTwo)).toBe('');
		expect(create).not.toHaveBeenCalled();
		const callback = vi.fn();
		updateLink({ ...params, viewId: 'view-one', linkKey: boardOne, viewName: 'Tasks' }, callback);
		updateLink({ ...params, viewId: 'view-two', linkKey: boardTwo, viewName: 'Tasks' }, callback);
		updateLink({ ...params, linkKey: shared }, callback);
	expect(callback).toHaveBeenLastCalledWith(false, undefined, expect.any(String));
		expect(create).toHaveBeenCalledTimes(2);
		expect(stored.get(boardOne).name).toMatch(/^Blackboard connections · Tasks \([0-9a-f]{6}\)$/);
		expect(stored.get(boardOne).name).not.toBe(stored.get(boardTwo).name);
		expect(records.get('a')[boardOne]).toEqual([ 'b' ]);
		expect(records.get('a')[boardTwo]).toEqual([ 'b' ]);
		expect(records.get('a')[shared]).toEqual([ 'outside-filter', 'b' ]);
		const visible = (viewId: string) => getLinks(records.get('a'), getBlackboardLinkKey('space', getBlackboardConnectionProperty('root', 'block', viewId)));
		expect(visible('view-one')).toEqual([ 'b' ]);
		expect(records.get('a')[shared]).toEqual([ 'outside-filter', 'b' ]);
		updateLink({ ...params, viewId: 'view-one', linkKey: boardOne, add: false }, callback);
		expect(modify).toHaveBeenLastCalledWith([ 'a' ], [ { relationKey: boardOne, remove: [ 'b' ] } ], expect.any(Function));
		expect(visible('view-one')).toEqual([]);
		expect(visible('view-two')).toEqual([ 'b' ]);
		expect(records.get('a')[shared]).toEqual([ 'outside-filter', 'b' ]);
		expect(callback).toHaveBeenLastCalledWith(true, boardOne);
		updateLink({ ...params, viewId: 'view-one', linkKey: boardOne, viewName: 'Renamed' }, callback);
		expect(create).toHaveBeenCalledTimes(2);
		expect(stored.get(boardOne).name).toContain('Tasks');
		expect(records.get('a').project).toEqual([ 'existing-project' ]);
	});
	it('rejects arbitrary and legacy relation writes and never creates a property when removing a missing board link', () => {
		const { create, modify } = setup();
		const cb = vi.fn();
		updateLink({ ...params, linkKey: 'project' }, cb);
	updateLink({ ...params, linkKey: BLACKBOARD_LINK_KEY }, cb);
		updateLink({ ...params, add: false, linkKey: getBlackboardConnectionProperty('root', 'block', 'missing-view') }, cb);
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
		expect(cb.mock.calls).toEqual([ [ false, undefined, 'invalid' ], [ false, undefined, 'invalid' ], [ false, undefined, 'retry' ] ]);
	});
	it('validates the legacy relation through an exact read without mutating it', async () => {
		const { stored, modify, create, search } = setup({ ...relation, relationKey: BLACKBOARD_LINK_KEY });
		expect(await readLegacyLinkRelation('space')).toBe('valid');
		search.mockImplementationOnce((...args) => args.slice(-1)[0]({ error: { code: 14, transport: true } }));
		expect(await readLegacyLinkRelation('space')).toBe('retry');
		stored.set(BLACKBOARD_LINK_KEY, { ...relation, relationKey: BLACKBOARD_LINK_KEY, relationFormat: I.RelationType.ShortText });
		expect(await readLegacyLinkRelation('space')).toBe('invalid');
		expect(modify).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
	});
	it('copies a snapshot edge using fresh object reads even after a source leaves the subscription', () => {
		const { records, modify } = setup();
		vi.spyOn(S.Detail, 'get').mockReturnValue(undefined);
		const callback = vi.fn();
		updateLink({ ...params, spaceId: 'space', silent: true }, callback);
		expect(modify).toHaveBeenCalledTimes(1);
		expect(records.get('a')[boardKey]).toEqual([ 'outside-filter', 'b' ]);
		expect(callback).toHaveBeenCalledWith(true, boardKey);
		records.get('a').isReadonly = true;
		updateLink({ ...params, spaceId: 'space', silent: true }, callback);
		expect(modify).toHaveBeenCalledTimes(1);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, expect.any(String));
	});
	it('reports a conflicting property definition instead of writing to it', () => {
		const { create, modify, toastShow } = setup({ ...relation, relationFormatObjectTypes: [ 'task' ] });
		const callback = vi.fn();
		updateLink(params, callback);
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
		expect(toastShow).toHaveBeenCalledWith({ text: 'blockDataviewBlackboardLinkInvalidProperty' });
		expect(callback).toHaveBeenCalledWith(false, undefined, expect.any(String));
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
		expect(callback).toHaveBeenLastCalledWith(false, undefined, expect.any(String));
	});
	it('refuses to recreate archived and deleted board properties', () => {
		const { stored, create, modify } = setup({ ...relation, isArchived: true });
		const callback = vi.fn();
		updateLink(params, callback);
		stored.set(boardKey, { ...relation, isDeleted: true });
		updateLink(params, callback);
		expect(callback.mock.calls).toEqual([ [ false, undefined, 'invalid' ], [ false, undefined, 'invalid' ] ]);
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
	});
	it('refuses late creation after the specified dataview was removed', () => {
		const { search, create, modify } = setup(null);
		const callback = vi.fn();
		const perform = search.getMockImplementation();
		search.mockImplementationOnce((...args) => {
			vi.spyOn(S.Record, 'getView').mockReturnValue(undefined);
			perform(...args);
		});
		updateLink({ ...params, viewId: 'view' }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, expect.any(String));
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
	});

	it('distinguishes transient card and property reads from a confirmed missing card', () => {
		const { records, search, modify } = setup();
		const callback = vi.fn();
		const beforeWrite = vi.fn(() => true);
		const perform = search.getMockImplementation();
		const failure = (...args) => args.slice(-1)[0]({ error: { code: 14, transport: true } });
		search.mockImplementationOnce(failure);
		updateLink({ ...params, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, 'retry');
		search.mockImplementationOnce(perform).mockImplementationOnce(failure);
		updateLink({ ...params, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, 'retry');
		records.delete('b');
		updateLink({ ...params, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, 'invalid');
		expect(beforeWrite).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
	});

	it('reads back an attempted delta after a lost response and reports uncertainty only when readback fails', () => {
		const { search, modify } = setup();
		const callback = vi.fn();
		const beforeWrite = vi.fn(() => true);
		const apply = modify.getMockImplementation();
		modify.mockImplementationOnce((...args) => {
			apply(...args.slice(0, -1), () => args.slice(-1)[0]({ error: { code: 14, transport: true } }));
		});
		updateLink({ ...params, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(true, boardKey);
		expect(beforeWrite).toHaveBeenCalledTimes(1);
		modify.mockImplementationOnce((...args) => {
			search.mockImplementationOnce((...readArgs) => readArgs.slice(-1)[0]({ error: { code: 14, transport: true } }));
			args.slice(-1)[0]({ error: { code: 14, transport: true } });
		});
		updateLink({ ...params, add: false, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, 'uncertain');
		expect(beforeWrite).toHaveBeenCalledTimes(2);
	});

	it('refuses wrong view IDs and a view restricted during property preflight', () => {
		const { search, create, modify } = setup(null);
		const callback = vi.fn();
		const beforeWrite = vi.fn(() => true);
		const getView = vi.spyOn(S.Record, 'getView').mockReturnValueOnce({ id: 'other' } as I.View);
		updateLink({ ...params, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, 'retry');
		getView.mockRestore();
		const perform = search.getMockImplementation();
		search.mockImplementationOnce(perform).mockImplementationOnce((...args) => {
			vi.spyOn(S.Block, 'checkFlags').mockReturnValue(false);
			perform(...args);
		});
		updateLink({ ...params, beforeWrite }, callback);
		expect(callback).toHaveBeenLastCalledWith(false, undefined, 'retry');
		expect(beforeWrite).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
		expect(modify).not.toHaveBeenCalled();
	});
});
