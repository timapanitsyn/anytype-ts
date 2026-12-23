import { useCallback, useSyncExternalStore } from 'react';
import { reaction } from 'mobx';
import * as I from 'Interface';
import Storage from 'Lib/storage';
import { blackboardPreferenceKey, readBlackboard, writeBlackboard } from './model';

const layoutEvent = 'blackboardLayoutChanged';
const markerPrefix = 'blackboardLayout:';
const writes = new Map<string, Promise<boolean>>();

function markerAddress (key: string) {
	const [, spaceId, rootId, blockId, viewId] = JSON.parse(key.slice('blackboard:'.length));
	return { spaceId, rootId, blockId, viewId, field: markerPrefix + viewId };
};

// The marker belongs to the actual view and is replicated with its dataview block.
// Include the owner IDs so cloning a block cannot accidentally reuse the marker.
const markerValue = (rootId: string, blockId: string, viewId: string, enabled: boolean) =>
	JSON.stringify([ 1, rootId, blockId, viewId, enabled ]);

export function getSharedBlackboardMode (key: string): 'enabled' | 'disabled' | '' {
	const { rootId, blockId, viewId, field } = markerAddress(key);
	const value = S.Block?.getLeaf(rootId, blockId)?.fields?.[field];
	if (value === markerValue(rootId, blockId, viewId, true)) return 'enabled';
	if (value === markerValue(rootId, blockId, viewId, false)) return 'disabled';
	return '';
};

export function publishBlackboardMode (key: string, enabled: boolean): Promise<boolean> {
	const { spaceId, rootId, blockId, viewId, field } = markerAddress(key);
	const lock = JSON.stringify([ spaceId, rootId, blockId ]);
	const previous = writes.get(lock) || Promise.resolve(true);
	const write = () => new Promise<boolean>(resolve => {
		const block = S.Block.getLeaf(rootId, blockId);
		if (!block || !S.Record.getView(rootId, blockId, viewId) || !U.Space.canMyParticipantWrite(spaceId) ||
			!S.Block.checkFlags(rootId, blockId, [ I.RestrictionDataview.View ])) {
			resolve(false);
			return;
		};
		const value = markerValue(rootId, blockId, viewId, enabled);
		if (block.fields?.[field] === value) {
			resolve(true);
			return;
		};
		C.BlockSetFields(rootId, blockId, { ...block.fields, [field]: value }, message => {
			const success = message?.error?.code === 0 && S.Block.getLeaf(rootId, blockId)?.fields?.[field] === value &&
				Boolean(S.Record.getView(rootId, blockId, viewId));
			if (success) window.dispatchEvent(new CustomEvent(layoutEvent, { detail: key }));
			resolve(success);
		});
	});
	// The native LockManager adopts the promise returned by its callback.
	// Older DOM declarations incorrectly model this as Promise<Promise<boolean>>.
	const task = previous.catch(() => false).then(() => globalThis.navigator?.locks ?
		globalThis.navigator.locks.request('blackboard-mode:' + lock, write) as unknown as Promise<boolean> : write());
	writes.set(lock, task);
	void task.finally(() => { if (writes.get(lock) === task) writes.delete(lock); }).catch(() => {});
	return task;
};

export const getBlackboardPreferenceKey = (rootId: string, blockId: string, viewId: string) => (
	blackboardPreferenceKey(Storage.getAccountId(), S.Common.space, rootId, blockId, viewId)
);

export const isBlackboardEnabled = (key: string) => {
	try {
		const shared = getSharedBlackboardMode(key);
		if (shared) return shared === 'enabled';
		return Storage.get(key, true)?.enabled === true;
	} catch {
		return false;
	};
};

export const setBlackboardEnabled = (key: string, enabled: boolean) => {
	const { spaceId, rootId, blockId } = markerAddress(key);
	const queued = writes.has(JSON.stringify([ spaceId, rootId, blockId ]));
	if (!queued && isBlackboardEnabled(key) === enabled) return;
	// Once migrated, toggling Graph/Blackboard changes the shared view marker.
	// A legacy local board publishes only after its existing layout is copied.
	if (getSharedBlackboardMode(key) || queued) {
		void publishBlackboardMode(key, enabled).then(success => {
			if (!success) Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') });
		}).catch(() => Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') }));
		return;
	};
	writeBlackboard(key, { ...readBlackboard(key), enabled });
	window.dispatchEvent(new CustomEvent(layoutEvent, { detail: key }));
};

const useBlackboardPreference = <T>(key: string, read: (key: string) => T) => {
	const subscribe = useCallback((listener: () => void) => {
		const onChange = (event: CustomEvent<string>) => {
			if (event.detail === key) listener();
		};
		window.addEventListener(layoutEvent, onChange);
		const dispose = reaction(() => read(key), listener);
		return () => { dispose(); window.removeEventListener(layoutEvent, onChange); };
	}, [ key, read ]);
	const snapshot = () => read(key);
	return useSyncExternalStore(subscribe, snapshot, snapshot);
};

export const useBlackboardLayout = (key: string) => useBlackboardPreference(key, isBlackboardEnabled);
export const useSharedBlackboardMode = (key: string) => useBlackboardPreference(key, getSharedBlackboardMode);

// Store card color independently of the canvas geometry, which may be saved by
// an in-flight drag or camera update after the Layout menu has changed the color.
export const getBlackboardColorRelationKey = (key: string): string => {
	try {
		const value = Storage.get(`${key}:cardColor`, true);
		return typeof value === 'string' ? value : '';
	} catch {
		return '';
	};
};

export const setBlackboardColorRelationKey = (key: string, relationKey: string) => {
	if (getBlackboardColorRelationKey(key) === relationKey) return;
	try {
		Storage.set(`${key}:cardColor`, relationKey, true);
	} catch (error) {
		console.warn('[Blackboard] Could not persist card color', error);
	};
	window.dispatchEvent(new CustomEvent(layoutEvent, { detail: key }));
};

export const useBlackboardColorRelationKey = (key: string) => useBlackboardPreference(key, getBlackboardColorRelationKey);
