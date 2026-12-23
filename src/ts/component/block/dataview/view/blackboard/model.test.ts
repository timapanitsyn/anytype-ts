import { describe, expect, it, vi } from 'vitest';
import Storage from 'Lib/storage';
import { availableCard } from './geometry';
import * as I from 'Interface';
import { blackboardPreferenceKey, getBlackboardCardKeys, getBlackboardQuery, readBlackboard, writeBlackboard } from './model';

vi.mock('Lib/storage', () => ({ default: { get: vi.fn(), set: vi.fn() } }));

describe('Blackboard view', () => {
	it('uses a scoped local preference and defaults to Graph', () => {
		const key = blackboardPreferenceKey('account', 'space', 'root', 'block', 'view');
		const other = blackboardPreferenceKey('account', 'space', 'root', 'block', 'other');
		expect(key).not.toBe(other);
		const state = readBlackboard(key);
		expect(state).toEqual({ enabled: false, height: 500, positions: {} });
		writeBlackboard(key, { ...state, enabled: true });
		expect(Storage.set).toHaveBeenLastCalledWith(key, { ...state, enabled: true }, true);
	});

	it('allocates distinct positions by ID and reuses an empty slot', () => {
		const positions = {};
		for (let i = 0; i < 40; i++) {
			positions[`object-${i}`] = availableCard(positions, { x: 64, y: 64 }, 3);
		};
		expect(new Set(Object.values(positions).map(point => JSON.stringify(point))).size).toBe(40);
		const slot = positions['object-1'];
		delete positions['object-1'];
		expect(availableCard(positions, { x: 64, y: 64 }, 3)).toEqual(slot);
	});

	it('builds a real collection or source query with the active view and search filters', () => {
		const filter = { relationKey: 'status', condition: I.FilterCondition.Equal, value: 'ready' };
		const view = { id: 'view', filters: [ filter ], sorts: [] } as I.View;
		vi.stubGlobal('Dataview', {
			getActiveFilters: () => [ filter ], getFilteredFilters: filters => filters, filterMapper: filter => filter,
			getFilteredSorts: sorts => sorts, sortMapper: sort => sort,
		});
		vi.stubGlobal('U', { Common: { objectCopy: value => structuredClone(value) }, Object: { excludeFromSet: () => [ 1 ] } });
		vi.stubGlobal('S', { Common: { space: 'space' } });
		vi.stubGlobal('J', { Relation: { default: [ 'id', 'name' ] } });
		const props = {
			rootId: 'root', isCollection: true, getView: () => view, getTarget: () => ({ id: 'collection' }),
			getSources: () => [ 'source' ], getSearchIds: () => [ 'id-a', 'id-b' ],
		} as I.ViewComponent;
		const collection = getBlackboardQuery(props, [ 'status', 'nextStep' ]);
		expect(collection.keys).toEqual([ 'id', 'name', 'status', 'nextStep' ]);
		expect(collection).toMatchObject({ collectionId: 'collection', sources: [], limit: 0, noDeps: false });
		expect(collection.filters).toEqual(expect.arrayContaining([
			expect.objectContaining(filter), expect.objectContaining({ relationKey: 'id', value: [ 'id-a', 'id-b' ] }),
		]));
		expect(getBlackboardQuery({ ...props, isCollection: false })).toMatchObject({ collectionId: '', sources: [ 'source' ] });
		expect(getBlackboardQuery({ ...props, getSearchIds: () => [] })).toBeNull();
		vi.unstubAllGlobals();
	});

	it('subscribes to an eligible color property even when it is hidden from the card fields', () => {
		const status = { relationKey: 'status', name: 'Status', format: I.RelationType.Select };
		const tags = { relationKey: 'tags', name: 'Tags', format: I.RelationType.MultiSelect };
		const relations = [ status, tags, { ...status, relationKey: 'archived', isArchived: true }, { ...status, relationKey: 'object', format: I.RelationType.Object } ];
		vi.stubGlobal('J', { Relation: { default: [ 'id', 'name' ] } });
		vi.stubGlobal('S', { Record: { getDataviewRelations: () => relations } });
		vi.stubGlobal('Relation', { getSetOfObjects: vi.fn(() => []) });
		vi.stubGlobal('U', { Common: { arrayUniqueObjects: (items, key) => [ ...new Map(items.map(item => [ item[key], item ])).values() ] } });
		const props = { rootId: 'root', block: { id: 'block' }, getTarget: () => ({ id: 'collection' }) } as I.ViewComponent;
		const visible = [ 'tags' ];
		try {
			expect(getBlackboardCardKeys(props, visible, 'nextStep', 'status')).toEqual({ colorRelationKey: 'status', keys: [ 'id', 'name', 'tags', 'nextStep', 'status' ] });
			expect(visible).toEqual([ 'tags' ]);
			expect(getBlackboardCardKeys(props, visible, 'nextStep', 'tags')).toEqual({ colorRelationKey: 'tags', keys: [ 'id', 'name', 'tags', 'nextStep' ] });
			for (const key of [ '', 'missing', 'archived', 'object' ]) {
				expect(getBlackboardCardKeys(props, visible, 'nextStep', key)).toEqual({ colorRelationKey: '', keys: [ 'id', 'name', 'tags', 'nextStep' ] });
			};
			expect(Relation.getSetOfObjects).toHaveBeenCalledWith('root', 'collection', I.ObjectLayout.Relation);
		} finally {
			vi.unstubAllGlobals();
		};
	});
});
