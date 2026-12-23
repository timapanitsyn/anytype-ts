import { afterEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import { BLACKBOARD_LINK_KEY, getBlackboardConnectionProperty } from './links';
import { getBlackboardGeometryProperty } from './sharedGeometry';
import { getBlackboardLayoutProperty } from './sharedMode';
import { detectArchivedBoardProperties, removeViewWithBlackboardCleanup, restoreArchivedBoardProperties } from './viewCleanup';

const rootId = 'root';
const blockId = 'block';
const viewId = 'view';
const spaceId = 'space';
const linkKey = getBlackboardConnectionProperty(rootId, blockId, viewId);
const geometryKey = getBlackboardGeometryProperty(rootId, blockId, viewId);
const layoutKey = getBlackboardLayoutProperty(rootId, blockId, viewId);
const property = {
	id: 'connections', spaceId, layout: I.ObjectLayout.Relation, relationKey: linkKey,
	relationFormat: I.RelationType.Object, relationMaxCount: 0, relationFormatObjectTypes: [], restrictions: [],
};
const geometry = { ...property, id: 'geometry', relationKey: geometryKey, relationFormat: I.RelationType.LongText };
const layout = { ...geometry, id: 'layout', relationKey: layoutKey };

function setup () {
	const records = new Map<string, any[]>([[ linkKey, [ property ] ], [ geometryKey, [ geometry ] ], [ layoutKey, [ layout ] ]]);
	const state = { exists: true, canWrite: true, spaceId };
	const rootMarker = JSON.stringify([ 1, rootId, blockId, viewId, true ]);
	const root = { id: rootId, [layoutKey]: rootMarker };
	const getView = vi.fn(() => state.exists ? { id: viewId } : undefined);
	const search = vi.fn((...args: any[]) => {
		const key = args[1][0].value;
		args[args.length - 1]({ error: { code: 0 }, records: records.get(key) || [] });
	});
	const archive = vi.fn((...args: any[]) => {
		for (const [ key, items ] of records) {
			records.set(key, items.map(item => args[0].includes(item.id) ? { ...item, isArchived: args[1] } : item));
		};
		args[args.length - 1]({ error: { code: 0 } });
	});
	const remove = vi.fn((_rootId: string, _blockId: string, _viewId: string, _callback: (message: any) => void) => {});
	const onRemoved = vi.fn();
	const toastShow = vi.fn();
	vi.stubGlobal('C', { BlockDataviewViewDelete: remove, ObjectSearch: search, ObjectListSetIsArchived: archive });
	vi.stubGlobal('S', {
		Detail: { get: () => ({ ...root, spaceId: state.spaceId }) },
		Record: { getView },
		Block: { checkFlags: () => true, isAllowed: (restrictions, flags) => !flags.some(flag => restrictions?.includes(flag)) },
	});
	vi.stubGlobal('U', { Space: { canMyParticipantWrite: () => state.canWrite } });
	vi.stubGlobal('J', { Relation: { relation: [ 'id', 'relationKey' ] } });
	vi.stubGlobal('Relation', { getArrayValue: value => value ? [ value ].flat() : [] });
	vi.stubGlobal('Preview', { toastShow });
	vi.stubGlobal('translate', key => key);
	const start = () => removeViewWithBlackboardCleanup(rootId, blockId, viewId, onRemoved);
	const finish = (code = 0) => {
		if (!code) state.exists = false;
		remove.mock.lastCall[3]({ error: { code } });
	};
	return { records, state, root, rootMarker, search, archive, remove, onRemoved, toastShow, start, finish };
};

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

afterEach(() => vi.unstubAllGlobals());

describe('Blackboard view removal property cleanup', () => {
	it('archives only the three exact properties after confirmed view removal, without cascading', async () => {
		const { records, root, rootMarker, search, archive, onRemoved, toastShow, start, finish } = setup();
		records.set(BLACKBOARD_LINK_KEY, [{ ...property, id: 'legacy', relationKey: BLACKBOARD_LINK_KEY }]);
		start();
		expect(search).not.toHaveBeenCalled();
		expect(archive).not.toHaveBeenCalled();
		finish();
		await settle();
		expect(onRemoved).toHaveBeenCalledOnce();
		expect(search.mock.calls.map(args => [ args[0], args[1][0].value ])).toEqual([ linkKey, linkKey, geometryKey, geometryKey, layoutKey, layoutKey ].map(key => [ spaceId, key ]));
		expect(archive.mock.calls.map(args => args.slice(0, 3))).toEqual([[ [ 'connections' ], true, true ], [ [ 'geometry' ], true, true ], [ [ 'layout' ], true, true ]]);
		expect(toastShow).toHaveBeenCalledWith({ action: I.ToastAction.Archive, ids: [ 'connections', 'geometry', 'layout' ] });
		expect(root[layoutKey]).toBe(rootMarker);
	});

	it('does not perform cleanup when native deletion fails or is unconfirmed', async () => {
		const { search, archive, remove, onRemoved, start } = setup();
		start();
		remove.mock.calls[0][3]({ error: { code: 1 } });
		start();
		remove.mock.lastCall[3]({});
		await settle();
		expect(search).not.toHaveBeenCalled();
		expect(archive).not.toHaveBeenCalled();
		expect(onRemoved).not.toHaveBeenCalled();
	});

	it.each([
		{ relationKey: BLACKBOARD_LINK_KEY },
		{ relationKey: getBlackboardConnectionProperty(rootId, blockId, 'other-view') },
		{ spaceId: 'other-space' },
		{ layout: I.ObjectLayout.Page },
		{ relationFormat: I.RelationType.Select },
		{ relationMaxCount: 1 },
		{ isReadonly: true },
		{ restrictions: [ I.RestrictionObject.Delete ] },
		{ isArchived: true },
	])('rejects a matching-query result with unsafe details %j', async patch => {
		const { records, archive, start, finish } = setup();
		records.set(linkKey, [{ ...property, ...patch }]);
		records.delete(geometryKey);
		records.delete(layoutKey);
		start(); finish();
		await settle();
		expect(archive).not.toHaveBeenCalled();
	});

	it('rejects ambiguous properties and skips absent properties', async () => {
		const { records, archive, start, finish } = setup();
		records.set(linkKey, [ property, { ...property, id: 'duplicate' } ]);
		records.delete(geometryKey);
		records.delete(layoutKey);
		start(); finish();
		await settle();
		expect(archive).not.toHaveBeenCalled();
	});

	it('does not archive if permission is revoked or the view is restored before lookup completes', async () => {
		const { state, search, archive, start, finish } = setup();
		search.mockImplementationOnce((...args: any[]) => {
			state.exists = true;
			args[args.length - 1]({ error: { code: 0 }, records: [ property ] });
		});
		start(); finish();
		await settle();
		expect(archive).not.toHaveBeenCalled();
		start();
		state.canWrite = false;
		finish();
		await settle();
		expect(archive).not.toHaveBeenCalled();
	});

	it('keeps processing independent properties if an archive command fails', async () => {
		const { archive, toastShow, start, finish } = setup();
		archive.mockImplementationOnce((...args: any[]) => args[args.length - 1]({ error: { code: 1 } }));
		start(); finish();
		await settle();
		expect(archive).toHaveBeenCalledTimes(3);
		expect(toastShow).toHaveBeenCalledWith({ text: 'blockDataviewBlackboardCleanupFailed' });
	});
});

describe('Recovering archived Blackboard view properties', () => {
	it('detects archived properties read-only, then restores only exact owned properties by explicit action', async () => {
		const { records, root, rootMarker, archive, search, toastShow } = setup();
		records.set(linkKey, [{ ...property, isArchived: true }]);
		records.set(geometryKey, [{ ...geometry, isArchived: true }]);
		records.set(layoutKey, [{ ...layout, isArchived: true }]);
		expect(await detectArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(true);
		expect(archive).not.toHaveBeenCalled();
		expect(search.mock.calls[0][1].slice(1)).toEqual([
			{ relationKey: 'isArchived', condition: I.FilterCondition.None, value: null },
			{ relationKey: 'isDeleted', condition: I.FilterCondition.None, value: null },
		]);
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(true);
		expect(archive.mock.calls.map(args => args.slice(0, 3))).toEqual([[ [ 'connections' ], false, true ], [ [ 'geometry' ], false, true ], [ [ 'layout' ], false, true ]]);
		expect(toastShow).toHaveBeenCalledWith({ action: I.ToastAction.Restore, ids: [ 'connections', 'geometry', 'layout' ] });
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(true);
		expect(archive).toHaveBeenCalledTimes(3);
		expect(await detectArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		expect(root[layoutKey]).toBe(rootMarker);
	});

	it('never restores permanently deleted, different-space, duplicate or wrong-key relations', async () => {
		const { records, archive } = setup();
		records.set(linkKey, [{ ...property, isArchived: true, isDeleted: true }]);
		records.set(geometryKey, [{ ...geometry, isArchived: true, spaceId: 'other-space' }]);
		expect(await detectArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		records.set(linkKey, [{ ...property, isArchived: true }, { ...property, id: 'duplicate', isArchived: true }]);
		records.set(geometryKey, [{ ...geometry, isArchived: true, relationKey: BLACKBOARD_LINK_KEY }]);
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		expect(archive).not.toHaveBeenCalled();
	});

	it('requires an existing view and write permission for detection and restoration', async () => {
		const { records, state, search, archive } = setup();
		records.set(linkKey, [{ ...property, isArchived: true }]);
		state.exists = false;
		expect(await detectArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		state.exists = true;
		state.canWrite = false;
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		expect(search).not.toHaveBeenCalled();
		expect(archive).not.toHaveBeenCalled();
	});

	it('rejects stale archive status even after an apparently successful restore command', async () => {
		const { records, archive } = setup();
		records.set(layoutKey, [{ ...layout, isArchived: true }]);
		archive.mockImplementationOnce((...args) => args.slice(-1)[0]({ error: { code: 0 } }));
		expect(await restoreArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(false);
		expect(await detectArchivedBoardProperties(spaceId, rootId, blockId, viewId)).toBe(true);
	});
});
