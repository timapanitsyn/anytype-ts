import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { observable, runInAction } from 'mobx';
import * as I from 'Interface';
import relationKeys from '../../json/relation';
import Dataview from './dataview';
import Storage from './storage';
import Relation from './relation';
import { boardSelectionId, cardInstanceId, getSelectionObjectId } from '../component/block/dataview/view/board/drag';

const rootId = 'object-board-root';
const blockId = 'object-board-block';
const relationKey = 'assignee';
const participantId = '_participant_space_account';
const view = { id: 'view', type: I.ViewType.Board, groupRelationKey: relationKey, filters: [] } as I.View;
const participant = { id: participantId, layout: I.ObjectLayout.Participant, name: 'Participant', iconImage: 'avatar' };
const project = { id: 'project', layout: I.ObjectLayout.Page, name: 'Project', iconEmoji: '📁' };
const task = { id: 'task', layout: I.ObjectLayout.Task, name: 'Task', done: true };

let linkedValues: ReturnType<typeof observable.box<string[][]>>;
let storedDetails: Map<string, any>;
let batches: { param: any, callback: () => void }[];
let relationFormat: I.RelationType;
let options: ReturnType<typeof observable.map<string, any>>;
const detailKey = (subId: string, id: string) => `${subId}:${id}`;

const setDetails = (subId: string, ...objects: any[]) => {
	objects.forEach(object => storedDetails.set(detailKey(subId, object.id), object));
};

const subscribe = vi.fn();
const destroyList = vi.fn();

describe('Object board destination details', () => {
	beforeEach(() => {
		linkedValues = observable.box([ [ participantId, project.id ], [ project.id, task.id ] ]);
		relationFormat = I.RelationType.Object;
		options = observable.map<string, any>();
		storedDetails = new Map();
		setDetails('participant-space', participant);
		batches = [];
		subscribe.mockReset();
		subscribe.mockImplementation((param, callback) => callback({ error: { code: 0 } }));
		destroyList.mockClear();
		vi.spyOn(Storage, 'get').mockReturnValue({});
		vi.stubGlobal('Relation', Relation);
		vi.stubGlobal('J', { Relation: relationKeys, Constant: { subId: { participant: 'participant' } } });
		const groupsByStore = new Map<string, any[]>();
		const totalsBySubId = new Map<string, number>();
		vi.stubGlobal('S', {
			Auth: { account: { id: 'account' } },
			Common: { space: 'space' },
			Block: { getLeaf: () => ({ id: blockId, content: {} }) },
			Record: {
				getGroupSubId: (...args: string[]) => args.join('-'),
				getSubId: (...args: string[]) => args.join('-'),
				getRelationByKey: (key: string) => key == relationKey ? { format: relationFormat } : null,
				getOption: (id: string) => options.get(id),
				getGroup: (_rootId: string, storeId: string, id: string) => groupsByStore.get(storeId)?.find(group => group.id == id),
				getGroups: (_rootId: string, storeId: string) => groupsByStore.get(storeId) || [],
				getMeta: (subId: string) => ({ total: totalsBySubId.get(subId) || 0 }),
				getRecordIds: () => linkedValues.get().map((_, i) => String(i)),
				groupsSet: vi.fn((_rootId: string, storeId: string, groups: any[]) => groupsByStore.set(storeId, groups)),
				groupsClear: vi.fn((_rootId: string, storeId: string) => groupsByStore.delete(storeId)),
				metaSet: vi.fn((subId: string, _blockId: string, meta: { total: number }) => totalsBySubId.set(subId, meta.total)),
			},
			Detail: {
				getRaw: (_subId: string, id: string) => ({ [relationKey]: linkedValues.get()[Number(id)] }),
				get: (subId: string, id: string) => storedDetails.get(detailKey(subId, id)) || { id, _empty_: true },
			},
		});
		vi.stubGlobal('U', {
			Common: {
				objectCopy: (object: any) => ({ ...object }),
				objectLength: (object: any) => Object.keys(object).length,
				arrayUnique: (items: any[]) => [ ...new Set(items) ],
			},
			Object: { excludeFromSet: () => [], isCollectionLayout: () => false },
			Space: { getParticipant: (id: string) => storedDetails.get(detailKey('participant-space', id)) || null },
			Subscription: {
				subscribe, destroyList,
				spaceSubId: (id: string) => `${id}-space`,
				subscribeIds: (param: any, callback: () => void) => batches.push({ param, callback }),
			},
		});
		Dataview.loadGroupList(rootId, blockId, view.id, { setOf: [] }, view);
	});

	afterEach(() => {
		Dataview.releaseBoardGroups(rootId, blockId);
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it('uses a single distinct-ID details subscription with complete standard rendering keys', () => {
		expect(subscribe.mock.calls[0][0].keys).toEqual([ 'id', relationKey ]);
		expect(batches).toHaveLength(1);
		expect(batches[0].param.ids).toEqual([ participantId, project.id, task.id ]);
		expect(batches[0].param.keys).toEqual(expect.arrayContaining([ 'name', 'layout', 'iconEmoji', 'iconImage', 'done', 'isArchived', 'isDeleted' ]));
		setDetails(batches[0].param.subId, project, task);
		expect(Dataview.getBoardGroupDetails(rootId, blockId, project.id)).toEqual({ subId: batches[0].param.subId, object: project });
		expect(Dataview.getBoardGroupDetails(rootId, blockId, task.id)).toEqual({ subId: batches[0].param.subId, object: task });
	});

	it('creates one column per person and shows a shared card instance once in each, with a separate empty column', () => {
		const secondPerson = '_participant_space_second';
		const records = [
			{ id: 'shared-task', values: [ participantId, secondPerson, participantId ] },
			{ id: 'single-task', values: [ participantId ] },
			{ id: 'unassigned-task', values: [] },
		];
		runInAction(() => linkedValues.set(records.map(it => it.values)));
		const groups = vi.mocked(S.Record.groupsSet).mock.lastCall[2];
		expect(groups.map(it => it.id)).toEqual([ 'empty', participantId, secondPerson ]);
		expect(groups.map(it => it.value)).toEqual([ [], [ participantId ], [ secondPerson ] ]);
		expect(S.Record.metaSet).toHaveBeenLastCalledWith(S.Record.getSubId(rootId, blockId), '', { total: 3 });

		const relation = { relationKey, format: I.RelationType.Object };
		const filters = groups.map(group => Dataview.getGroupFilter(relation, group.value));
		expect(filters).toEqual([
			{ relationKey, condition: I.FilterCondition.Empty, value: null },
			{ relationKey, condition: I.FilterCondition.In, value: [ participantId ] },
			{ relationKey, condition: I.FilterCondition.In, value: [ secondPerson ] },
		]);
		expect(Dataview.getGroupFilter({ ...relation, format: I.RelationType.MultiSelect }, [ participantId ]).condition).toBe(I.FilterCondition.ExactIn);

		// Model the membership predicate used by each column's search subscription.
		// Each matching record is returned once, even when its relation has duplicates.
		const cardIds = filters.map(filter => records.filter(record =>
			filter.condition == I.FilterCondition.Empty ? !record.values.length : record.values.some(value => filter.value.includes(value)),
		).map(record => record.id));
		expect(cardIds).toEqual([ [ 'unassigned-task' ], [ 'shared-task', 'single-task' ], [ 'shared-task' ] ]);
		const sharedInstances = groups.slice(1).map(group => cardInstanceId(group.id, 'shared-task'));
		expect(new Set(sharedInstances).size).toBe(2);
		expect(groups.slice(1).map(group => getSelectionObjectId(boardSelectionId(blockId, group.id, 'shared-task')))).toEqual([ 'shared-task', 'shared-task' ]);
	});

	it('uses a distinct column per tag with its native color, while widget and Status filters stay exact', () => {
		Dataview.releaseBoardGroups(rootId, blockId);
		relationFormat = I.RelationType.MultiSelect;
		batches = [];
		const records = [
			{ id: 'shared-task', values: [ 'tag-a', 'tag-b', 'tag-a' ] },
			{ id: 'single-task', values: [ 'tag-a' ] },
			{ id: 'empty-task', values: [] },
		];
		runInAction(() => {
			options.set('tag-a', { name: 'Red tag', color: 'red' });
			options.set('tag-b', { name: 'Blue tag', color: 'blue' });
			linkedValues.set(records.map(it => it.values));
		});
		Dataview.loadGroupList(rootId, blockId, view.id, { setOf: [] }, view);
		const groups = vi.mocked(S.Record.groupsSet).mock.lastCall[2];
		expect(vi.mocked(S.Record.groupsSet).mock.lastCall[1]).toBe(Dataview.getBoardGroupStoreId(blockId, true));
		expect(Dataview.getBoardGroupStoreId(blockId, true)).not.toBe(Dataview.getBoardGroupStoreId(blockId, false));
		expect(groups).toEqual([
			{ id: 'empty', value: [], isHidden: false, bgColor: 'grey' },
			{ id: 'tag-a', value: [ 'tag-a' ], isHidden: false, bgColor: 'red' },
			{ id: 'tag-b', value: [ 'tag-b' ], isHidden: false, bgColor: 'blue' },
		]);
		expect(batches).toHaveLength(0);
		const relation = { relationKey, format: I.RelationType.MultiSelect };
		const filters = groups.map(group => Dataview.getGroupFilter(relation, group.value, true));
		expect(filters.map(filter => filter.condition)).toEqual([ I.FilterCondition.Empty, I.FilterCondition.In, I.FilterCondition.In ]);
		expect(filters.map(filter => records.filter(record =>
			filter.condition == I.FilterCondition.Empty ? !record.values.length : record.values.some(value => filter.value.includes(value)),
		).map(record => record.id))).toEqual([ [ 'empty-task' ], [ 'shared-task', 'single-task' ], [ 'shared-task' ] ]);
		expect(Dataview.getGroupFilter(relation, [ 'tag-a', 'tag-b' ]).condition).toBe(I.FilterCondition.ExactIn);
		expect(Dataview.getGroupFilter({ ...relation, format: I.RelationType.Select }, [ 'tag-a' ], true).condition).toBe(I.FilterCondition.ExactIn);
		vi.spyOn(Relation, 'getSetOfObjects').mockReturnValue([]);
		expect(Dataview.getDetails(rootId, blockId, rootId, view.id, 'tag-b', view)).toEqual({ [relationKey]: [ 'tag-b' ] });
		expect(Dataview.getDetails(rootId, blockId, rootId, view.id, 'empty', view)).toEqual({ [relationKey]: [] });
		runInAction(() => options.set('tag-b', { name: 'Blue tag', color: 'green' }));
		expect(vi.mocked(S.Record.groupsSet).mock.lastCall[2].find(group => group.id == 'tag-b').bgColor).toBe('green');
	});

	it('prefers the participant subscription over a nameless linked record and preserves avatar', () => {
		setDetails(batches[0].param.subId, { id: participantId, name: 'Untitled' });
		const details = Dataview.getBoardGroupDetails(rootId, blockId, participantId);
		expect(details).toEqual({ subId: 'participant-space', object: participant });
		// CellObject resolves the value ID again from the subId supplied by its caller.
		expect(S.Detail.get(details.subId, participantId, [])).toEqual(participant);
	});

	it('uses a loaded column while details are pending and preserves unavailable groups', () => {
		const columnSubId = Dataview.getBoardSubId(rootId, blockId, project.id, true);
		setDetails(columnSubId, project);
		expect(Dataview.getBoardGroupDetails(rootId, blockId, project.id)).toEqual({ subId: columnSubId, object: project });
		setDetails(batches[0].param.subId, { ...project, isArchived: true });
		expect(Dataview.getBoardGroupObject(rootId, blockId, project.id)).toMatchObject({ isArchived: true });
		expect(Dataview.getBoardGroupObject(rootId, blockId, 'missing')).toBeNull();
		expect(Dataview.getBoardGroupObject(rootId, blockId, 'empty')).toBeNull();
	});

	it('reuses unchanged destination IDs and cleans up replaced and late subscriptions', () => {
		const initial = batches[0];
		runInAction(() => linkedValues.set([ [ task.id, participantId ], [ project.id ] ]));
		expect(batches).toHaveLength(1);
		runInAction(() => linkedValues.set([ [ task.id ] ]));
		expect(batches).toHaveLength(2);
		expect(batches[1].param.ids).toEqual([ task.id ]);
		expect(batches[1].param.subId).not.toEqual(initial.param.subId);
		expect(destroyList).toHaveBeenCalledWith([ initial.param.subId ], true);
		destroyList.mockClear();
		initial.callback();
		expect(destroyList).toHaveBeenCalledWith([ initial.param.subId ], true);
	});

	it('updates the count without replacing identical groups when another card joins an existing group', () => {
		const groupWrites = vi.mocked(S.Record.groupsSet).mock.calls.length;
		runInAction(() => linkedValues.set([ ...linkedValues.get(), [ project.id ] ]));
		expect(S.Record.groupsSet).toHaveBeenCalledTimes(groupWrites);
		expect(S.Record.metaSet).toHaveBeenLastCalledWith(S.Record.getSubId(rootId, blockId), '', { total: 3 });
		expect(batches).toHaveLength(1);
	});
});
