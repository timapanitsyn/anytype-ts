import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BlackboardDrawer, { selectBlackboardDrawerRecords } from './drawer';

vi.mock('Component', async () => ({
	Filter: React.forwardRef(() => React.createElement('input')),
	Icon: () => null,
	IconObject: ({ object }) => React.createElement('span', { 'data-record-id': object.id }),
}));

vi.mock('react-virtualized', async importOriginal => ({
	...await importOriginal<typeof import('react-virtualized')>(),
	AutoSizer: ({ children }) => children({ width: 280, height: 360 }),
}));

const records = Array.from({ length: 10_000 }, (_, index) => ({
	id: `object-${index}`,
	name: index < 2 ? 'Same name' : `Object ${index}`,
}));
const placed = new Set([ 'object-0', 'object-3' ]);

describe('Blackboard object drawer', () => {
	beforeEach(() => {
		vi.stubGlobal('U', {
			Object: { name: record => record.name || 'Untitled' },
			String: { sprintf: (template, name) => `${template} ${name}` },
		});
		vi.stubGlobal('translate', key => key);
	});
	afterEach(() => vi.unstubAllGlobals());

	it('virtualizes a 10,000-object drawer with the existing List component', () => {
		const markup = renderToStaticMarkup(React.createElement(BlackboardDrawer, {
			records, placedIds: placed, onLocate: vi.fn(),
		}));
		const visible = markup.match(/data-record-id=/g) || [];
		expect(visible.length).toBeGreaterThan(0);
		expect(visible.length).toBeLessThan(30);
		expect(markup).toContain('data-record-id="object-1"');
		expect(markup).not.toContain('data-record-id="object-0"');
		expect(markup).not.toContain('data-record-id="object-9999"');
		expect(markup).not.toContain('blackboardDrawerAction');
		expect(markup).toContain('draggable="true"');
	});

	it('both tabs respect the records already filtered by the active dataview subscription', () => {
		const filtered = records.filter(record => [ 'object-0', 'object-1' ].includes(record.id));
		expect(selectBlackboardDrawerRecords(filtered, placed, 'all', '').map(record => record.id)).toEqual([ 'object-0', 'object-1' ]);
		expect(selectBlackboardDrawerRecords(filtered, placed, 'unplaced', '').map(record => record.id)).toEqual([ 'object-1' ]);
	});

	it('filtering by name keeps equal-name records distinct and respects placement by ID', () => {
		expect(selectBlackboardDrawerRecords(records, placed, 'unplaced', '')).toHaveLength(9998);
		expect(selectBlackboardDrawerRecords(records, placed, 'all', '')).toHaveLength(10000);
		expect(selectBlackboardDrawerRecords(records, placed, 'unplaced', ' SAME NAME ').map(record => record.id)).toEqual([ 'object-1' ]);
		expect(selectBlackboardDrawerRecords(records, placed, 'all', 'same name').map(record => record.id)).toEqual([ 'object-0', 'object-1' ]);
		expect(selectBlackboardDrawerRecords(records, placed, 'all', 'object 9999').map(record => record.id)).toEqual([ 'object-9999' ]);
	});
});
