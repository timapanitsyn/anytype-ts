import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as I from 'Interface';
import MenuDiscussions from './discussions';

vi.mock('Component', () => ({
	Icon: () => null,
	IconObject: () => null,
	ObjectName: () => null,
	Filter: React.forwardRef(() => null),
	Button: () => null,
	Loader: () => React.createElement('span', { 'data-loading': true }),
}));

vi.mock('../comment/form', () => ({ default: () => null }));

vi.mock('react-virtualized', async importOriginal => ({
	...await importOriginal<typeof import('react-virtualized')>(),
	List: React.forwardRef<any, any>(({ className, rowCount }) => React.createElement('div', { className, 'data-row-count': rowCount })),
}));

const entry = { id: 'one', sourceId: 'source', unread: true, forMe: true, mine: false };

const renderInbox = (status: 'loading' | 'complete' | 'partial', entries = [ entry ]) => {
	vi.stubGlobal('translate', (key: string) => key);
	vi.stubGlobal('S', {
		Auth: { account: { id: 'account' } },
		Common: { space: 'space' },
		Menu: { isOpen: () => false },
		Discussions: { getInboxFilter: () => 'all', getEntries: () => entries, getHistoryStatus: () => status },
	});
	return renderToStaticMarkup(React.createElement(MenuDiscussions, { id: 'discussions', param: { data: {} } } as I.Menu));
};

describe('Discussions history display', () => {
	afterEach(() => vi.unstubAllGlobals());

	it('keeps the existing list directly beneath the tabs during and after history loading', () => {
		for (const status of [ 'loading', 'complete' ] as const) {
			const markup = renderInbox(status);
			expect(markup).toContain('discussionsInbox (1)');
			expect(markup).toMatch(/<\/button><\/div><div class="inboxListHost"/);
			expect(markup).toContain('data-row-count="1"');
			expect(markup).not.toContain('inboxHistoryStatus');
			expect(markup).not.toContain('data-loading');
		}
	});

	it('shows an initial native loader only while no comment rows are available', () => {
		const markup = renderInbox('loading', []);
		expect(markup).toContain('aria-busy="true"');
		expect(markup).toContain('data-loading="true"');
		expect(markup).not.toContain('inboxHistoryStatus');
	});

	it('retains the partial-history retry below the list', () => {
		const markup = renderInbox('partial');
		expect(markup.indexOf('inboxHistoryStatus')).toBeGreaterThan(markup.indexOf('data-row-count="1"'));
		expect(markup).toContain('discussionsHistoryPartial');
		expect(markup).toContain('commonRetry');
	});
});
