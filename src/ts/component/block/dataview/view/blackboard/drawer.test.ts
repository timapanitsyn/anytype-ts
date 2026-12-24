import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import BlackboardCard, { getBlackboardCardRelations } from './card';
import BlackboardDrawer, { blackboardDrawerCardRowHeight, selectBlackboardDrawerRecords } from './drawer';

vi.mock('Component', async () => ({
	Filter: React.forwardRef(() => React.createElement('input')),
	Icon: () => null,
	IconObject: ({ object }) => React.createElement('span', { 'data-record-id': object.id }),
	ObjectName: ({ object }) => React.createElement('span', null, object.name),
	Cell: React.forwardRef<any, any>(({ elementId, readonly, relationKey, onClick, onCellChange, tooltipParam }) => React.createElement('div', {
		id: elementId, 'data-readonly': readonly, 'data-relation': relationKey, 'data-edit-handler': Boolean(onClick || onCellChange), 'data-tooltip': Boolean(tooltipParam?.text),
	})),
}));

vi.mock('react-virtualized', async importOriginal => ({
	...await importOriginal<typeof import('react-virtualized')>(),
	AutoSizer: ({ children }) => children({ width: 280, height: 360 }),
}));

const records = Array.from({ length: 10_000 }, (_, index) => ({
	id: `object-${index}`,
	spaceId: 'space',
	name: index < 2 ? 'Same name' : `Object ${index}`,
}));
const placed = new Set([ 'object-0', 'object-3' ]);
const cardProps = {
	rootId: 'root', blockId: 'block', subId: 'subscription', relationKeys: [],
	viewProps: { readonly: true, getView: () => ({} as I.View), loadData: vi.fn() },
};

describe('Blackboard object drawer', () => {
	beforeEach(() => {
		vi.stubGlobal('U', {
			Space: { canMyParticipantWrite: () => true },
			Object: { name: record => record.name || 'Untitled' },
			String: { sprintf: (template, name) => `${template} ${name}` },
		});
		vi.stubGlobal('translate', key => key);
		vi.stubGlobal('Relation', {
			cellId: (prefix, key, recordId) => [ prefix, key, recordId ].join('-'),
			getOptions: () => [ { color: 'blue' } ],
		});
		vi.stubGlobal('S', { Block: { isAllowed: () => true }, Record: { getRelationByKey: key => ({ id: key, format: I.RelationType.Select }) } });
	});
	afterEach(() => vi.unstubAllGlobals());

	it('virtualizes a 10,000-object drawer with the existing List component', () => {
		const markup = renderToStaticMarkup(React.createElement(BlackboardDrawer, {
			records, placedIds: placed, cardProps, colorRelationKey: '',
		}));
		const visible = markup.match(/data-record-id=/g) || [];
		expect(visible.length).toBeGreaterThan(0);
		expect(visible.length).toBeLessThan(30);
		expect(markup).toContain('data-record-id="object-1"');
		expect(markup).not.toContain('data-record-id="object-0"');
		expect(markup).not.toContain('data-record-id="object-9999"');
		expect(markup).not.toContain('blackboardDrawerAction');
		expect(markup).toContain('draggable="true"');
		expect(markup).toContain('blackboardDrawerCard');
		expect(markup).not.toContain('blackboardNode');
		expect(markup).toContain('blockDataviewBlackboardDrawerTitle');
		expect(markup).toContain('blackboardDrawerSearchToggle');
		expect(markup).not.toContain('blackboardDrawerTabs');
	});

	it('does not make unplaced read-only objects draggable', () => {
		const markup = renderToStaticMarkup(React.createElement(BlackboardDrawer, {
			records: [{ ...records[1], isReadonly: true }], placedIds: placed, cardProps, colorRelationKey: '',
		}));
		expect(markup).toContain('draggable="false"');
		expect(markup).not.toContain('isDraggable');
	});

	it('uses the canvas card, shared color and separate display-only cell anchors in the configured property order', () => {
		const record = records[1];
		const props = { ...cardProps, relationKeys: [ 'status', 'description' ] };
		const markup = renderToStaticMarkup(React.createElement(BlackboardDrawer, {
			records: [ record ], placedIds: placed, cardProps: props, colorRelationKey: 'status',
		}));
		const canvas = renderToStaticMarkup(React.createElement(BlackboardCard, { ...props, viewProps: { ...props.viewProps, readonly: false }, record }));
		expect(markup).toContain('cardColor-blue');
		expect(markup).toContain('blackboardCardContent');
		expect(markup).toContain('id="blackboard-subscription-drawer-status-object-1" data-readonly="true"');
		expect(markup.indexOf('data-relation="status"')).toBeLessThan(markup.indexOf('data-relation="description"'));
		expect(canvas).toContain('id="blackboard-subscription-status-object-1" data-readonly="true"');
		expect(canvas).not.toContain('data-edit-handler="true"');
	expect(canvas).not.toContain('data-tooltip="true"');
		expect(markup).not.toContain('data-edit-handler="true"');
	expect(markup).not.toContain('data-tooltip="true"');
		expect(markup).not.toContain('id="blackboard-subscription-status-object-1"');
	});

	it('matches row height to the currently available visible properties, including large property sets', () => {
		const properties = Array.from({ length: 20 }, (_, i) => `property-${i}`);
		vi.stubGlobal('S', { Block: { isAllowed: () => true }, Record: { getRelationByKey: key => key === 'missing' ? undefined : ({ id: key, isHidden: key === 'hidden' }) } });
		const visible = getBlackboardCardRelations([ 'name', ...properties, 'missing', 'hidden' ]);
		expect(visible).toEqual(properties);
		expect(blackboardDrawerCardRowHeight(visible.length)).toBe(550);
		expect(blackboardDrawerCardRowHeight(0)).toBe(46);
		const markup = renderToStaticMarkup(React.createElement(BlackboardDrawer, {
			records: [ records[1] ], placedIds: placed, cardProps: { ...cardProps, relationKeys: visible }, colorRelationKey: '',
		}));
		expect(markup).toContain('height:550px');
		expect(markup.match(/data-relation=/g)).toHaveLength(20);
	});

	it('unplaced cards respect the records already filtered by the active dataview subscription', () => {
		const filtered = records.filter(record => [ 'object-0', 'object-1' ].includes(record.id));
		expect(selectBlackboardDrawerRecords(filtered, placed, '').map(record => record.id)).toEqual([ 'object-1' ]);
	});

	it('filtering by name keeps equal-name records distinct and respects placement by ID', () => {
		expect(selectBlackboardDrawerRecords(records, placed, '')).toHaveLength(9998);
		expect(selectBlackboardDrawerRecords(records, placed, ' SAME NAME ').map(record => record.id)).toEqual([ 'object-1' ]);
		expect(selectBlackboardDrawerRecords(records, placed, 'object 9999').map(record => record.id)).toEqual([ 'object-9999' ]);
	});
});
