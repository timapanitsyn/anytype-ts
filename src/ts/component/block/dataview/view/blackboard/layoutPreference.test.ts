import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Storage from 'Lib/storage';
import GraphLayout from '../graphLayout';
import { getBlackboardPreferenceKey, isBlackboardEnabled, setBlackboardEnabled } from './layoutPreference';

vi.mock('Lib/storage', () => ({ default: { get: vi.fn(), set: vi.fn(), getAccountId: () => 'account' } }));
vi.mock('../graph', () => ({ default: React.forwardRef(() => React.createElement('span', null, 'Graph')) }));
vi.mock('./view', () => ({ default: React.forwardRef(() => React.createElement('span', null, 'Blackboard')) }));

describe('Blackboard layout preference', () => {
	const data = new Map<string, any>();
	beforeEach(() => {
		data.clear();
		vi.stubGlobal('S', { Common: { space: 'space' } });
		vi.stubGlobal('window', new EventTarget());
		vi.mocked(Storage.get).mockImplementation(key => data.get(key));
		vi.mocked(Storage.set).mockImplementation((key, state) => { data.set(key, state); });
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
});
