import { BLACKBOARD_LINK_KEY, canWriteBlackboardView, getBlackboardConnectionProperty, getLinks, isBlackboardLinkKey, LinkFailure, readBlackboardLink, readLegacyLinkRelation, updateLink } from './links';
import { edgeKey, Route, SIDES } from './geometry';
import type { BlackboardState } from './model';

export type BlackboardMigrationStatus = 'snapshot' | 'pending' | 'retry' | 'done' | 'blocked';

interface MigrationEdge {
	from: string;
	to: string;
	route?: Route;
};

interface MigrationProgress {
	index: number;
	phase: 'pending' | 'attempted' | 'copied' | 'done';
	skipped: number;
};

interface MigrationParams {
	preferenceKey: string;
	spaceId: string;
	rootId: string;
	blockId: string;
	viewId?: string;
	subId: string;
	linkKey: string;
	viewName?: string;
	readonly?: boolean;
	records: any[];
	positions: BlackboardState['positions'];
	routes?: BlackboardState['routes'];
	isCurrent: () => boolean;
	onRoute: (from: string, to: string, route: Route) => void;
	onChange: () => void;
};

const snapshotKey = (key: string) => key + ':connectionsMigration:v19:snapshot';
const progressKey = (key: string) => key + ':connectionsMigration:v19:progress';

// Storage's normal local API caches values across reads. Read these keys
// directly so another window's migration progress is visible before a write.
const readLocal = (key: string) => JSON.parse(localStorage.getItem(key) || 'null');
const writeLocal = (key: string, value: any) => localStorage.setItem(key, JSON.stringify(value));

const active = new Map<string, Promise<void>>();
const blocked = new Set<string>();
const retry = new Set<string>();
const initialProgress = (): MigrationProgress => ({ index: 0, phase: 'pending', skipped: 0 });

function readProgress (key: string): MigrationProgress | null {
	const value = readLocal(progressKey(key));
	if (value === null) return null;
	if (!Number.isInteger(value.index) || value.index < 0 ||
		!Number.isInteger(value.skipped) || value.skipped < 0 || value.skipped > value.index ||
		![ 'pending', 'attempted', 'copied', 'done' ].includes(value.phase)) {
		throw new Error('Invalid Blackboard migration progress');
	};
	return value;
};

export function getBlackboardMigrationStatus (key: string): BlackboardMigrationStatus {
	if (blocked.has(key)) return 'blocked';
	try {
		const progress = readProgress(key);
		if (progress?.phase === 'done') return 'done';
		if (localStorage.getItem(snapshotKey(key)) !== null) return retry.has(key) ? 'retry' : 'pending';
		if (progress) return 'blocked';
		const legacyMode = readLocal(key + ':connections');
		if (legacyMode === 'board') return 'done';
		if (legacyMode === 'shared' || legacyMode === null) return 'snapshot';
	} catch (error) {
		console.warn('[Blackboard] Could not read connection migration progress', error);
	};
	return 'blocked';
};

function validRoute (route: Route): boolean {
	return Boolean(route && SIDES.includes(route.from) && SIDES.includes(route.to));
};

function getSnapshot ({ records, positions, routes }: MigrationParams): MigrationEdge[] {
	const placed = new Map(records.filter(record => record?.id && !record._empty_ && Object.prototype.hasOwnProperty.call(positions, record.id)).map(record => [ record.id, record ]));
	const result: MigrationEdge[] = [];
	for (const [ from, record ] of placed) {
		for (const to of new Set(getLinks(record, BLACKBOARD_LINK_KEY))) {
			if (from === to || !placed.has(to)) continue;
			const route = routes?.[JSON.stringify([ BLACKBOARD_LINK_KEY, edgeKey(from, to) ])];
			result.push({ from, to, ...(validRoute(route) ? { route } : {}) });
		};
	};
	return result;
};

function readSnapshot (key: string): MigrationEdge[] {
	const snapshot = readLocal(snapshotKey(key));
	if (!Array.isArray(snapshot) || snapshot.some(edge => !edge || typeof edge.from !== 'string' || typeof edge.to !== 'string' ||
		!edge.from || !edge.to || edge.from === edge.to || (edge.route && !validRoute(edge.route)))) {
		throw new Error('Invalid Blackboard migration snapshot');
	};
	return snapshot;
};

/** Recheck storage on an explicit retry. Keep an invalid snapshot intact. */
export function retryBlackboardMigration (key: string): BlackboardMigrationStatus {
	try {
		const progress = readProgress(key);
		if (localStorage.getItem(snapshotKey(key)) !== null) {
			const snapshot = readSnapshot(key);
			if (progress && progress.index > snapshot.length) return 'blocked';
		};
		blocked.delete(key);
		retry.delete(key);
		return getBlackboardMigrationStatus(key);
	} catch {
		return 'blocked';
	};
};

async function runMigration (params: MigrationParams) {
	const { preferenceKey: key, linkKey, readonly, isCurrent, onChange, onRoute } = params;
	const canWrite = () => isCurrent() && canWriteBlackboardView(params);
	if (!canWrite()) return;

	const status = getBlackboardMigrationStatus(key);
	if (status === 'done' || status === 'blocked') return;
	if (!isBlackboardLinkKey(linkKey) || linkKey === BLACKBOARD_LINK_KEY ||
		linkKey !== getBlackboardConnectionProperty(params.rootId, params.blockId, params.viewId)) return;

	try {
		retry.delete(key);
		if (status === 'snapshot') {
			writeLocal(snapshotKey(key), getSnapshot(params));
			onChange();
		};
		const snapshot = readSnapshot(key);
		const storedProgress = readProgress(key);
		let progress = storedProgress || initialProgress();
		const save = (next: MigrationProgress) => {
			writeLocal(progressKey(key), next);
			progress = next;
		};
		if (progress.index > snapshot.length) throw new Error('Blackboard migration progress exceeds snapshot');

		if (!storedProgress && snapshot.length) {
			const valid = await readLegacyLinkRelation(params.spaceId);
			if (!canWrite()) return;
			if (valid === 'retry') {
				retry.add(key);
				return;
			};
			save(valid === 'valid' ? progress : { index: snapshot.length, skipped: snapshot.length, phase: 'pending' });
		};

		while (progress.index < snapshot.length && canWrite()) {
			const edge = snapshot[progress.index];
			if (progress.phase === 'attempted') {
				// A persisted v19 attempt can represent a write that happened
				// before the previous window closed. Inspect its current value only.
				const result = await readBlackboardLink(params.spaceId, edge.from, edge.to, linkKey);
				if (result === 'retry') {
					retry.add(key);
					return;
				};
				if (result === 'present') save({ ...progress, phase: 'copied' });
			};
			if (progress.phase === 'pending') {
				let storageError: unknown;
				const result = await new Promise<LinkFailure | 'copied'>(resolve => updateLink({
					spaceId: params.spaceId, rootId: params.rootId, blockId: params.blockId, viewId: params.viewId, subId: params.subId,
					recordId: edge.from, targetId: edge.to, add: true, readonly, linkKey, viewName: params.viewName, silent: true,
					isCurrent: canWrite,
					beforeWrite: () => {
						try {
							// Record an edge attempt before the native RPC or accepting
							// an existing edge as already copied.
							// Preflight failures leave the edge pending and retryable.
							save({ ...progress, phase: 'attempted' });
							return true;
						} catch (error) {
							storageError = error;
							return false;
						};
					},
				}, (success, _, failure) => resolve(success ? 'copied' : failure ?? 'uncertain')));
				if (storageError) throw storageError;
				if (result === 'copied') save({ ...progress, phase: 'copied' });
				if (result === 'retry' || result === 'uncertain') {
					retry.add(key);
					return;
				};
			};
			if (!canWrite()) return;

			const copied = progress.phase === 'copied';
			if (copied && edge.route) onRoute(edge.from, edge.to, edge.route);
			save({ index: progress.index + 1, phase: 'pending', skipped: progress.skipped + Number(!copied) });
		};
		if (progress.index !== snapshot.length || !canWrite()) return;

		save({ ...progress, phase: 'done' });
		localStorage.removeItem(snapshotKey(key));
		if (progress.skipped && isCurrent()) {
			Preview.toastShow({ text: translate('blockDataviewBlackboardMigrationSkipped') });
		};
	} catch (error) {
		// If we cannot persist the snapshot or progress, stop automatic writes.
		// The originals remain intact and the board remains usable.
		console.warn('[Blackboard] Could not save connection migration', error);
		blocked.add(key);
		if (isCurrent()) Preview.toastShow({ text: translate('blockDataviewBlackboardMigrationStorage') });
	};
};

/** Migrate the original filtered, placed edges only once, one native delta at a time. */
export async function migrateBlackboardLinks (params: MigrationParams): Promise<void> {
	const key = params.preferenceKey;
	const running = active.get(key);
	if (running) {
		await running;
		params.onChange();
		if (params.isCurrent() && [ 'snapshot', 'pending' ].includes(getBlackboardMigrationStatus(key))) await migrateBlackboardLinks(params);
		return;
	};
	const task = Promise.resolve().then(async () => {
		// Multiple app windows can open the same view. Chromium's Web Locks
		// serializes migration by local board key across those windows.
		const locks = globalThis.navigator?.locks;
		if (locks) await locks.request(progressKey(key), () => runMigration(params));
		else await runMigration(params);
	});
	active.set(key, task);
	try {
		await task;
	} finally {
		active.delete(key);
		params.onChange();
	};
};
