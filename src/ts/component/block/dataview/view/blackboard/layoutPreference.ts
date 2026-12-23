import { useCallback, useSyncExternalStore } from 'react';
import { reaction } from 'mobx';
import Storage from 'Lib/storage';
import { blackboardPreferenceKey, readBlackboard, writeBlackboard } from './model';
import { canPublishBlackboardMode, getSharedBlackboardMode, markerAddress, writeBlackboardMode } from './sharedMode';

export { canPublishBlackboardMode, getSharedBlackboardMode, hasCurrentBlackboardMode } from './sharedMode';

const layoutEvent = 'blackboardLayoutChanged';
const writes = new Map<string, Promise<boolean>>();
const writeKey = (key: string) => {
	const { spaceId, rootId, property } = markerAddress(key);
	return JSON.stringify([ spaceId, rootId, property ]);
};

export function publishBlackboardMode (key: string, enabled: boolean, onlyIfAbsent = false): Promise<boolean> {
	const lock = writeKey(key);
	const previous = writes.get(lock) || Promise.resolve(true);
	const write = async () => {
		if (!canPublishBlackboardMode(key)) return false;
		const success = await writeBlackboardMode(markerAddress(key), enabled, onlyIfAbsent);
		if (success) window.dispatchEvent(new CustomEvent(layoutEvent, { detail: key }));
		return success;
	};
	// The native LockManager adopts the promise returned by its callback.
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
	const queued = writes.has(writeKey(key));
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
