import { describe, expect, it, vi } from 'vitest';
import Storage from 'Lib/storage';
import { availableCard } from './geometry';
import * as I from 'Interface';
import { blackboardPreferenceKey, getBlackboardQuery, readBlackboard, writeBlackboard } from './model';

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
});
