import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BLACKBOARD_LINK_KEY, canWriteBlackboardView, getBlackboardConnectionProperty, LinkFailure, readBlackboardLink, readLegacyLinkRelation, updateLink } from './links';
import { getBlackboardMigrationStatus, migrateBlackboardLinks, retryBlackboardMigration } from './migration';
import { edgeKey, Route } from './geometry';

vi.mock('./links', async importOriginal => {
	const actual = await importOriginal<typeof import('./links')>();
	return { ...actual, updateLink: vi.fn(), readLegacyLinkRelation: vi.fn(), readBlackboardLink: vi.fn(), canWriteBlackboardView: vi.fn() };
});

const write = vi.mocked(updateLink);
const boardKey = getBlackboardConnectionProperty('root', 'block', 'view');
const route: Route = { from: 'top', to: 'bottom' };
const position = { x: 0, y: 0 };
let values: Map<string, string>;
let toastShow: ReturnType<typeof vi.fn>;

function params (key = 'board-one') {
	return {
		preferenceKey: key, spaceId: 'space', rootId: 'root', blockId: 'block', viewId: 'view', subId: 'sub',
		linkKey: boardKey, viewName: 'Board', readonly: false,
		records: [
			{ id: 'a', [BLACKBOARD_LINK_KEY]: [ 'a', 'b', 'b', 'outside', 'filtered' ] },
			{ id: 'b', [BLACKBOARD_LINK_KEY]: [ 'a' ] },
			{ id: 'outside', [BLACKBOARD_LINK_KEY]: [ 'a' ] },
		],
		positions: { a: position, b: position, filtered: position },
		routes: { [JSON.stringify([ BLACKBOARD_LINK_KEY, edgeKey('a', 'b') ])]: route },
		isCurrent: vi.fn(() => true), onRoute: vi.fn(), onChange: vi.fn(),
	};
};

beforeEach(() => {
	values = new Map();
	toastShow = vi.fn();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => values.set(key, value),
		removeItem: (key: string) => values.delete(key),
	});
	vi.stubGlobal('translate', (key: string) => key);
	vi.stubGlobal('Preview', { toastShow });
	vi.mocked(readLegacyLinkRelation).mockReset();
	vi.mocked(readLegacyLinkRelation).mockResolvedValue('valid');
	vi.mocked(readBlackboardLink).mockReset();
	vi.mocked(readBlackboardLink).mockResolvedValue('absent');
	vi.mocked(canWriteBlackboardView).mockImplementation(input => !input.readonly);
	write.mockReset();
	write.mockImplementation((_params, callback) => callback(true, boardKey));
});

afterEach(() => vi.unstubAllGlobals());

describe('Blackboard shared connection migration', () => {
	it('snapshots only connections between filtered placed records once and preserves explicit routes', async () => {
		const input = params();
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('snapshot');
		await migrateBlackboardLinks(input);
		expect(write.mock.calls.map(([p]) => [p.recordId, p.targetId])).toEqual([ [ 'a', 'b' ], [ 'b', 'a' ] ]);
		expect(write).toHaveBeenCalledWith(expect.objectContaining({ add: true, linkKey: boardKey, spaceId: 'space', silent: true }), expect.any(Function));
		expect(input.onRoute).toHaveBeenCalledExactlyOnceWith('a', 'b', route);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
		// Once migrated, a user can remove an edge without it reappearing later.
		write.mockClear();
		await migrateBlackboardLinks(input);
		expect(write).not.toHaveBeenCalled();
		expect(input.records[0][BLACKBOARD_LINK_KEY]).toEqual([ 'a', 'b', 'b', 'outside', 'filtered' ]);
	});

	it('never imports legacy links for a previously board-only view or a readonly view', async () => {
		const boardOnly = params();
		values.set(boardOnly.preferenceKey + ':connections', JSON.stringify('board'));
		expect(getBlackboardMigrationStatus(boardOnly.preferenceKey)).toBe('done');
		await migrateBlackboardLinks(boardOnly);
		const readonly = params('readonly-board');
		readonly.readonly = true;
		await migrateBlackboardLinks(readonly);
		expect(write).not.toHaveBeenCalled();
		expect(getBlackboardMigrationStatus(readonly.preferenceKey)).toBe('snapshot');
	});

	it('marks an empty board migrated without creating a property', async () => {
		const input = { ...params(), records: [], positions: {} };
		await migrateBlackboardLinks(input);
		expect(write).not.toHaveBeenCalled();
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('resumes the persisted snapshot on reentry, even when records and positions changed', async () => {
		const input = params();
		let complete: (success: boolean, key?: string, failure?: LinkFailure) => void;
		write.mockImplementationOnce((_params, callback) => { _params.beforeWrite(); complete = callback; });
		const first = migrateBlackboardLinks(input);
		await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('pending');
		input.isCurrent.mockReturnValue(false);
		const next = { ...params(), records: [], positions: {} };
		const second = migrateBlackboardLinks(next);
		complete(true);
		await Promise.all([ first, second ]);
		expect(write.mock.calls.map(([p]) => [p.recordId, p.targetId])).toEqual([ [ 'a', 'b' ], [ 'b', 'a' ] ]);
		expect(input.onRoute).not.toHaveBeenCalled();
		expect(next.onRoute).toHaveBeenCalledExactlyOnceWith('a', 'b', route);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('skips failed or missing edges once while continuing remaining edges and warning', async () => {
		const input = params();
		write.mockImplementationOnce((_params, callback) => callback(false, undefined, 'invalid'));
		await migrateBlackboardLinks(input);
		expect(write).toHaveBeenCalledTimes(2);
		expect(input.onRoute).not.toHaveBeenCalled();
		expect(toastShow).toHaveBeenCalledExactlyOnceWith({ text: 'blockDataviewBlackboardMigrationSkipped' });
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
		await migrateBlackboardLinks(input);
		expect(write).toHaveBeenCalledTimes(2);
	});

	it('does not replay an uncertain attempted write from an interrupted session', async () => {
		const input = params();
		const prefix = input.preferenceKey + ':connectionsMigration:v19:';
		values.set(prefix + 'snapshot', JSON.stringify([ { from: 'a', to: 'b' }, { from: 'b', to: 'a' } ]));
		values.set(prefix + 'progress', JSON.stringify({ index: 0, phase: 'attempted', skipped: 0 }));
		await migrateBlackboardLinks(input);
		expect(write).toHaveBeenCalledTimes(1);
		expect(write).toHaveBeenCalledWith(expect.objectContaining({ recordId: 'b', targetId: 'a' }), expect.any(Function));
		expect(toastShow).toHaveBeenCalledExactlyOnceWith({ text: 'blockDataviewBlackboardMigrationSkipped' });
	});

	it('skips candidate values if the legacy relation is no longer a valid object property', async () => {
		const input = params();
		vi.mocked(readLegacyLinkRelation).mockResolvedValue('invalid');
		await migrateBlackboardLinks(input);
		expect(write).not.toHaveBeenCalled();
		expect(toastShow).toHaveBeenCalledExactlyOnceWith({ text: 'blockDataviewBlackboardMigrationSkipped' });
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('keeps the original snapshot when legacy schema discovery fails and retries the read', async () => {
		const input = params();
		vi.mocked(readLegacyLinkRelation).mockResolvedValueOnce('retry');
		await migrateBlackboardLinks(input);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('retry');
		expect(write).not.toHaveBeenCalled();
		expect(toastShow).not.toHaveBeenCalled();
		await migrateBlackboardLinks({ ...input, records: [], positions: {} });
		expect(write).toHaveBeenCalledTimes(2);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('retries a confirmed preflight failure without consuming the edge', async () => {
		const input = params();
		write.mockImplementationOnce((_params, callback) => callback(false, undefined, 'retry'));
		await migrateBlackboardLinks(input);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('retry');
		const prefix = input.preferenceKey + ':connectionsMigration:v19:';
		expect(JSON.parse(values.get(prefix + 'progress'))).toEqual({ index: 0, phase: 'pending', skipped: 0 });
		await migrateBlackboardLinks(input);
		expect(write.mock.calls.map(([p]) => [p.recordId, p.targetId])).toEqual([ [ 'a', 'b' ], [ 'a', 'b' ], [ 'b', 'a' ] ]);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('resolves an uncertain write with readback, retaining the attempt when the read also fails', async () => {
		const input = params();
		write.mockImplementationOnce((params, callback) => {
			params.beforeWrite();
			callback(false, undefined, 'uncertain');
		});
		await migrateBlackboardLinks(input);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('retry');
		vi.mocked(readBlackboardLink).mockResolvedValueOnce('retry');
		await migrateBlackboardLinks(input);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('retry');
		expect(write).toHaveBeenCalledTimes(1);
		vi.mocked(readBlackboardLink).mockResolvedValueOnce('present');
		await migrateBlackboardLinks(input);
		expect(write.mock.calls.map(([p]) => [p.recordId, p.targetId])).toEqual([ [ 'a', 'b' ], [ 'b', 'a' ] ]);
		expect(input.onRoute).toHaveBeenCalledExactlyOnceWith('a', 'b', route);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('does not migrate after view permission is revoked mid-preflight', async () => {
		const input = params();
		vi.mocked(readLegacyLinkRelation).mockImplementationOnce(async () => {
			vi.mocked(canWriteBlackboardView).mockReturnValue(false);
			return 'valid';
		});
		await migrateBlackboardLinks(input);
		expect(write).not.toHaveBeenCalled();
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('pending');
	});

	it('notifies about a failed final copy after reopening the view', async () => {
		const input = { ...params(), records: [ { id: 'a', [BLACKBOARD_LINK_KEY]: [ 'b' ] }, { id: 'b' } ] };
		let complete: (success: boolean, key?: string, failure?: LinkFailure) => void;
		write.mockImplementationOnce((_params, callback) => { _params.beforeWrite(); complete = callback; });
		const first = migrateBlackboardLinks(input);
		await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(1));
		input.isCurrent.mockReturnValue(false);
		complete(false, undefined, 'invalid');
		await first;
		expect(toastShow).not.toHaveBeenCalled();
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('pending');
		await migrateBlackboardLinks(params());
		expect(write).toHaveBeenCalledTimes(1);
		expect(toastShow).toHaveBeenCalledExactlyOnceWith({ text: 'blockDataviewBlackboardMigrationSkipped' });
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});

	it('does not mutate when it cannot persist progress', async () => {
		const input = params('unavailable-storage-board');
		vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
		vi.stubGlobal('localStorage', {
			getItem: () => null,
			setItem: () => { throw new Error('Storage unavailable'); },
		});
		await migrateBlackboardLinks(input);
		expect(write).not.toHaveBeenCalled();
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('blocked');
		expect(toastShow).toHaveBeenCalledExactlyOnceWith({ text: 'blockDataviewBlackboardMigrationStorage' });
	});

	it('keeps malformed stored recovery data blocked when explicitly retried', async () => {
		const input = params('malformed-storage-board');
		const prefix = input.preferenceKey + ':connectionsMigration:v19:';
		values.set(prefix + 'snapshot', 'invalid');
		vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
		await migrateBlackboardLinks(input);
		expect(retryBlackboardMigration(input.preferenceKey)).toBe('blocked');
		expect(values.get(prefix + 'snapshot')).toBe('invalid');
		expect(write).not.toHaveBeenCalled();
	});

	it('allows retrying a storage failure once storage is available again', async () => {
		const input = params('recoverable-storage-board');
		const setItem = localStorage.setItem;
		vi.spyOn(localStorage, 'setItem').mockImplementationOnce(() => { throw new Error('Storage unavailable'); });
		vi.spyOn(console, 'warn').mockImplementationOnce(() => {});
		await migrateBlackboardLinks(input);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('blocked');
		vi.mocked(localStorage.setItem).mockImplementation(setItem);
		expect(retryBlackboardMigration(input.preferenceKey)).toBe('snapshot');
		await migrateBlackboardLinks(input);
		expect(getBlackboardMigrationStatus(input.preferenceKey)).toBe('done');
	});
});
