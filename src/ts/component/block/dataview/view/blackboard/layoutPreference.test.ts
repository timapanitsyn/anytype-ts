import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Storage from 'Lib/storage';
import GraphLayout from '../graphLayout';
import { getBlackboardPreferenceKey, isBlackboardEnabled, setBlackboardEnabled, getBlackboardColorRelationKey, setBlackboardColorRelationKey, useBlackboardColorRelationKey, getSharedBlackboardMode, hasCurrentBlackboardMode, canPublishBlackboardMode, publishBlackboardMode } from './layoutPreference';
import { readBlackboard, writeBlackboard } from './model';
import { getBlackboardLayoutProperty } from './sharedMode';
import * as I from 'Interface';

vi.mock('Lib/storage', () => ({ default: { get: vi.fn(), set: vi.fn(), getAccountId: vi.fn() } }));
vi.mock('../graph', () => ({ default: React.forwardRef(() => React.createElement('span', null, 'Graph')) }));
vi.mock('./view', () => ({ default: React.forwardRef(() => React.createElement('span', null, 'Blackboard')) }));

describe('Blackboard layout preference', () => {
	const data = new Map<string, any>();
	const commonMock = { space: 'space' };
	const property = (viewId: string) => getBlackboardLayoutProperty('root', 'block', viewId);
	const marker = (viewId: string, enabled: boolean) => JSON.stringify([ 1, 'root', 'block', viewId, enabled ]);
	function setupShared (canWrite = true) {
		const root: Record<string, any> = { id: 'root', spaceId: 'space', restrictions: [], native: 'keep' };
		const cached = { ...root };
		const block = { fields: { native: 'keep' } };
		const relations = new Map<string, any>();
		const update = vi.fn((_subId, item) => {
			if (item.id === 'root') Object.assign(cached, item.details);
		});
		vi.stubGlobal('S', {
			Common: commonMock,
			Block: { getLeaf: () => block, checkFlags: () => true, isAllowed: () => true },
			Record: { getView: (_rootId, _blockId, viewId) => ({ id: viewId }) },
			Detail: { get: () => cached, getRaw: () => cached, update },
		});
		vi.stubGlobal('U', { Space: { canMyParticipantWrite: () => canWrite }, Subscription: { spaceSubId: () => 'relation-sub' } });
		vi.stubGlobal('J', { Relation: { relation: [ 'id', 'relationKey' ], default: [ 'id', 'spaceId', 'restrictions' ] }, Constant: { subId: { relation: 'relation' } } });
		vi.stubGlobal('Relation', { getArrayValue: value => value ? [ value ].flat() : [] });
		const search = vi.fn((...args) => {
			const filter = args[1][0];
			const result = filter.relationKey === 'id' ? (filter.value === root.id ? [{ ...root }] : []) :
				relations.has(filter.value) ? [ relations.get(filter.value) ] : [];
			args.slice(-1)[0]({ error: { code: 0 }, records: result });
		});
		const create = vi.fn((details, spaceId, callback) => {
			const relation = { ...details, id: details.relationKey, spaceId, layout: I.ObjectLayout.Relation };
			relations.set(details.relationKey, relation);
			callback({ error: { code: 0 }, details: relation });
		});
		const write = vi.fn((ids, details, callback) => {
			if (ids[0] === root.id) root[details[0].key] = details[0].value;
			callback({ error: { code: 0 } });
		});
		const blockWrite = vi.fn();
		vi.stubGlobal('C', { ObjectSearch: search, ObjectCreateRelation: create, ObjectListSetDetails: write, BlockSetFields: blockWrite });
		return { root, cached, block, relations, update, search, create, write, blockWrite };
	};
	beforeEach(() => {
		data.clear();
		commonMock.space = 'space';
		vi.stubGlobal('S', { Common: commonMock });
		vi.stubGlobal('window', new EventTarget());
		vi.mocked(Storage.get).mockImplementation(key => data.get(key));
		vi.mocked(Storage.set).mockImplementation((key, state) => { data.set(key, state); });
		vi.mocked(Storage.getAccountId).mockReturnValue('account');
	});
	afterEach(() => vi.unstubAllGlobals());

	it('activates only one view, preserves placements, and notifies the selected layout', () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const otherKey = getBlackboardPreferenceKey('root', 'block', 'other');
		const eventHandler = vi.fn();
		window.addEventListener('blackboardLayoutChanged', eventHandler);
		data.set(key, { enabled: false, height: 600, positions: { object: { x: 32, y: 64 } } });
		setBlackboardEnabled(key, true);
		expect(isBlackboardEnabled(key)).toBe(true);
		expect(isBlackboardEnabled(otherKey)).toBe(false);
		expect(eventHandler.mock.calls[0][0].detail).toBe(key);
		setBlackboardEnabled(key, false);
		expect(data.get(key)).toMatchObject({ enabled: false, height: 600, positions: { object: { x: 32, y: 64 } } });
	});

	it('selects the native Graph or the standalone Blackboard using the same view type', () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const props = { rootId: 'root', block: { id: 'block' }, getView: () => ({ id: 'view' }) } as any;
		const render = () => renderToStaticMarkup(React.createElement(GraphLayout, props));
		expect(render()).toBe('<span>Graph</span>');
		setBlackboardEnabled(key, true);
		expect(render()).toBe('<span>Blackboard</span>');
		setBlackboardEnabled(key, false);
		expect(render()).toBe('<span>Graph</span>');
	});

	it('publishes independent root properties for each view without block-wide field writes', async () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const other = getBlackboardPreferenceKey('root', 'block', 'other');
		const { root, block, write, blockWrite, update } = setupShared();
		expect(await Promise.all([ publishBlackboardMode(key, true), publishBlackboardMode(other, true) ])).toEqual([ true, true ]);
		expect(block.fields.native).toBe('keep');
		expect(root.native).toBe('keep');
		expect(blockWrite).not.toHaveBeenCalled();
		expect(write).toHaveBeenCalledWith([ 'root' ], [{ key: property('view'), value: marker('view', true) }], expect.any(Function));
		expect(write).toHaveBeenCalledWith([ 'root' ], [{ key: property('other'), value: marker('other', true) }], expect.any(Function));
		expect(update).toHaveBeenCalledWith('root', { id: 'root', details: { [property('view')]: marker('view', true) } }, false);
		expect(getSharedBlackboardMode(key)).toBe('enabled');
		expect(getSharedBlackboardMode(other)).toBe('enabled');
		// Different local account, same synchronized dataview.
		vi.mocked(Storage.getAccountId).mockReturnValueOnce('colleague');
		expect(isBlackboardEnabled(getBlackboardPreferenceKey('root', 'block', 'view'))).toBe(true);
		await publishBlackboardMode(key, false);
		expect(isBlackboardEnabled(key)).toBe(false);
		expect(isBlackboardEnabled(other)).toBe(true);
	});

	it('does not publish a view marker without write access', async () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const { write, create } = setupShared(false);
		expect(await publishBlackboardMode(key, true)).toBe(false);
		expect(write).not.toHaveBeenCalled();
		expect(create).not.toHaveBeenCalled();
	});

	it('reads an old block marker, upgrades it explicitly, and prefers the current root marker', async () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const { block, root, blockWrite } = setupShared();
		block.fields['blackboardLayout:view'] = marker('view', true);
		expect(getSharedBlackboardMode(key)).toBe('enabled');
		expect(hasCurrentBlackboardMode(key)).toBe(false);
		expect(canPublishBlackboardMode(key)).toBe(true);
		expect(await publishBlackboardMode(key, true, true)).toBe(true);
		expect(hasCurrentBlackboardMode(key)).toBe(true);
		expect(await publishBlackboardMode(key, false)).toBe(true);
		expect(root[property('view')]).toBe(marker('view', false));
		expect(getSharedBlackboardMode(key)).toBe('disabled');
		expect(block.fields['blackboardLayout:view']).toBe(marker('view', true));
		expect(blockWrite).not.toHaveBeenCalled();
	});

	it('never overwrites a current mode when upgrading a stale legacy marker', async () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const { root, write } = setupShared();
		root[property('view')] = marker('view', false);
		expect(await publishBlackboardMode(key, true, true)).toBe(true);
		expect(write).not.toHaveBeenCalled();
		expect(getSharedBlackboardMode(key)).toBe('disabled');
	});

	it('rejects malformed or inactive metadata and unconfirmed native readback', async () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const { root, relations, create, write } = setupShared();
		root[property('view')] = 'malformed';
		expect(await publishBlackboardMode(key, true)).toBe(false);
		expect(create).not.toHaveBeenCalled();
		delete root[property('view')];
		relations.set(property('view'), { id: 'archived', isArchived: true });
		expect(await publishBlackboardMode(key, true)).toBe(false);
		expect(create).not.toHaveBeenCalled();
		relations.clear();
		write.mockImplementationOnce((_ids, _details, callback) => callback({ error: { code: 0 } }));
		expect(await publishBlackboardMode(key, true)).toBe(false);
		expect(getSharedBlackboardMode(key)).toBe('');
	});

	it('persists and publishes per-view card color changes independently of canvas edits', () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const otherKey = getBlackboardPreferenceKey('root', 'block', 'other');
		const eventHandler = vi.fn();
		window.addEventListener('blackboardLayoutChanged', eventHandler);
		const layout = { ...readBlackboard(key), enabled: true, height: 600, positions: { object: { x: 32, y: 64 } } };
		writeBlackboard(key, layout);
		const Indicator = () => React.createElement('span', null, useBlackboardColorRelationKey(key));
		const render = () => renderToStaticMarkup(React.createElement(Indicator));
		expect(render()).toBe('<span></span>');
		setBlackboardColorRelationKey(key, 'status');
		expect(render()).toBe('<span>status</span>');
		expect(eventHandler.mock.calls[0][0].detail).toBe(key);
		expect(getBlackboardColorRelationKey(otherKey)).toBe('');
		expect(getBlackboardColorRelationKey(getBlackboardPreferenceKey('root', 'other', 'view'))).toBe('');
		expect(getBlackboardColorRelationKey(getBlackboardPreferenceKey('other', 'block', 'view'))).toBe('');
		vi.mocked(Storage.getAccountId).mockReturnValueOnce('other-account');
		expect(getBlackboardColorRelationKey(getBlackboardPreferenceKey('root', 'block', 'view'))).toBe('');
		commonMock.space = 'other-space';
		expect(getBlackboardColorRelationKey(getBlackboardPreferenceKey('root', 'block', 'view'))).toBe('');
		commonMock.space = 'space';
		expect(Storage.set).toHaveBeenLastCalledWith(`${key}:cardColor`, 'status', true);
		writeBlackboard(key, { ...layout, height: 650 });
		expect(getBlackboardColorRelationKey(key)).toBe('status');
		setBlackboardEnabled(key, false);
		setBlackboardEnabled(key, true);
		expect(getBlackboardColorRelationKey(key)).toBe('status');
		setBlackboardColorRelationKey(key, '');
		expect(render()).toBe('<span></span>');
		expect(readBlackboard(key)).toMatchObject({ enabled: true, height: 650, positions: layout.positions });
		data.set(`${key}:cardColor`, 123);
		expect(getBlackboardColorRelationKey(key)).toBe('');
	});
});
