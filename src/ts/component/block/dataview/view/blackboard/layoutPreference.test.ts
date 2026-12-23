import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Storage from 'Lib/storage';
import GraphLayout from '../graphLayout';
import { getBlackboardPreferenceKey, isBlackboardEnabled, setBlackboardEnabled, getBlackboardColorRelationKey, setBlackboardColorRelationKey, useBlackboardColorRelationKey, getBlackboardConnectionsMode, setBlackboardConnectionsMode, useBlackboardConnectionsMode } from './layoutPreference';
import { readBlackboard, writeBlackboard } from './model';

vi.mock('Lib/storage', () => ({ default: { get: vi.fn(), set: vi.fn(), getAccountId: vi.fn() } }));
vi.mock('../graph', () => ({ default: React.forwardRef(() => React.createElement('span', null, 'Graph')) }));
vi.mock('./view', () => ({ default: React.forwardRef(() => React.createElement('span', null, 'Blackboard')) }));

describe('Blackboard layout preference', () => {
	const data = new Map<string, any>();
	const commonMock = { space: 'space' };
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

	it('stores Shared or This board only independently for each view and keeps geometry and routes during toggles', () => {
		const key = getBlackboardPreferenceKey('root', 'block', 'view');
		const otherKey = getBlackboardPreferenceKey('root', 'block', 'other');
		const eventHandler = vi.fn();
		window.addEventListener('blackboardLayoutChanged', eventHandler);
		const layout = { ...readBlackboard(key), enabled: true, positions: { object: { x: 32, y: 64 } }, routes: { route: { from: 'left', to: 'right' } } } as ReturnType<typeof readBlackboard>;
		writeBlackboard(key, layout);
		const Indicator = () => React.createElement('span', null, useBlackboardConnectionsMode(key));
		const render = () => renderToStaticMarkup(React.createElement(Indicator));
		expect(render()).toBe('<span>shared</span>');
		setBlackboardConnectionsMode(key, 'board');
		expect(render()).toBe('<span>board</span>');
		expect(getBlackboardConnectionsMode(otherKey)).toBe('shared');
		expect(eventHandler.mock.calls[0][0].detail).toBe(key);
		setBlackboardColorRelationKey(key, 'status');
		writeBlackboard(key, { ...layout, height: 650 });
		setBlackboardConnectionsMode(key, 'shared');
		expect(render()).toBe('<span>shared</span>');
		expect(readBlackboard(key)).toMatchObject({ height: 650, positions: layout.positions, routes: layout.routes });
		expect(getBlackboardColorRelationKey(key)).toBe('status');
		data.set(`${key}:connections`, 'invalid');
		expect(getBlackboardConnectionsMode(key)).toBe('shared');
	});
});
