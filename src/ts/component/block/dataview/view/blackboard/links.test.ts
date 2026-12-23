import { afterEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import { getLinks, isLinkRelation, linkOperation, updateLink } from './links';

const relation = { format: I.RelationType.Object, relationKey: 'next', maxCount: 0 };
const source = { id: 'a', spaceId: 'space', next: [ 'outside-filter' ], restrictions: [] };
const target = { id: 'b', spaceId: 'space', type: 'task' };
const params = { rootId: 'root', blockId: 'block', subId: 'subscription', recordId: 'a', nextKey: 'next', targetId: 'b', add: true };

afterEach(() => vi.unstubAllGlobals());

describe('Blackboard relation links', () => {
	it('only accepts writable multiple-object properties', () => {
		expect(isLinkRelation(relation)).toBe(true);
		expect(isLinkRelation({ ...relation, maxCount: 1 })).toBe(false);
		expect(isLinkRelation({ ...relation, isReadonlyValue: true })).toBe(false);
		expect(isLinkRelation({ ...relation, format: I.RelationType.Select })).toBe(false);
	});
	it('keeps outgoing edges by ID and rejects invalid mutations', () => {
		expect(getLinks(source, 'next')).toEqual([ 'outside-filter' ]);
		expect(linkOperation('next', [], 'a', 'a', true)).toBeNull();
		expect(linkOperation('next', [ 'b' ], 'a', 'b', true)).toEqual({});
		expect(linkOperation('next', [ 'c', 'd' ], 'a', 'b', true, 2)).toBeNull();
		expect(linkOperation('next', [ 'outside-filter', 'b' ], 'a', 'b', false)).toEqual({ relationKey: 'next', remove: [ 'b' ] });
	});
	it('reads by ID and uses the atomic add operation, preserving off-board links', () => {
		vi.stubGlobal('S', { Record: { getRelationByKey: () => relation }, Detail: { get: () => source }, Block: { isAllowed: () => true } });
		vi.stubGlobal('U', { Space: { canMyParticipantWrite: () => true } });
		vi.stubGlobal('J', { Relation: { default: [ 'id', 'type' ] } });
		vi.stubGlobal('Relation', { getArrayValue: value => value ? [ value ].flat() : [] });
		vi.stubGlobal('translate', key => key);
		vi.stubGlobal('Preview', { toastShow: vi.fn() });
		const search = vi.fn().mockImplementationOnce((...args) => args[args.length - 1]({ records: [ source, target ] }))
			.mockImplementationOnce((...args) => args[args.length - 1]({ records: [ { ...source, next: [ 'outside-filter', 'b', 'remote-add' ] } ] }));
		const modify = vi.fn((...args) => args[args.length - 1]({ error: { code: 0 } }));
		vi.stubGlobal('C', { ObjectSearch: search, ObjectListModifyDetailValues: modify });
		const callback = vi.fn();
		updateLink(params, callback);
		expect(search).toHaveBeenCalledTimes(2);
		expect(modify).toHaveBeenCalledWith([ 'a' ], [ { relationKey: 'next', add: [ 'b' ] } ], expect.any(Function));
		expect(callback).toHaveBeenCalledWith(true);
	});
});
