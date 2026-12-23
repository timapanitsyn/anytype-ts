import { useCallback, useSyncExternalStore } from 'react';
import Storage from 'Lib/storage';
import { blackboardPreferenceKey, readBlackboard, writeBlackboard } from './model';

const layoutEvent = 'blackboardLayoutChanged';

export const getBlackboardPreferenceKey = (rootId: string, blockId: string, viewId: string) => (
	blackboardPreferenceKey(Storage.getAccountId(), S.Common.space, rootId, blockId, viewId)
);

export const isBlackboardEnabled = (key: string) => {
	try {
		return Storage.get(key, true)?.enabled === true;
	} catch {
		return false;
	};
};

export const setBlackboardEnabled = (key: string, enabled: boolean) => {
	if (isBlackboardEnabled(key) === enabled) return;
	writeBlackboard(key, { ...readBlackboard(key), enabled });
	window.dispatchEvent(new CustomEvent(layoutEvent, { detail: key }));
};

const useBlackboardPreference = <T>(key: string, read: (key: string) => T) => {
	const subscribe = useCallback((listener: () => void) => {
		const onChange = (event: CustomEvent<string>) => {
			if (event.detail === key) listener();
		};
		window.addEventListener(layoutEvent, onChange);
		return () => window.removeEventListener(layoutEvent, onChange);
	}, [ key ]);
	const snapshot = () => read(key);
	return useSyncExternalStore(subscribe, snapshot, snapshot);
};

export const useBlackboardLayout = (key: string) => useBlackboardPreference(key, isBlackboardEnabled);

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

export type BlackboardConnectionsMode = 'shared' | 'board';

// Independent of geometry and card color, so a delayed canvas save cannot change modes.
export const getBlackboardConnectionsMode = (key: string): BlackboardConnectionsMode => {
	try {
		return Storage.get(`${key}:connections`, true) === 'board' ? 'board' : 'shared';
	} catch {
		return 'shared';
	};
};

export const setBlackboardConnectionsMode = (key: string, mode: BlackboardConnectionsMode) => {
	if (getBlackboardConnectionsMode(key) === mode) return;
	try {
		Storage.set(`${key}:connections`, mode, true);
	} catch (error) {
		console.warn('[Blackboard] Could not persist connections mode', error);
	};
	window.dispatchEvent(new CustomEvent(layoutEvent, { detail: key }));
};

export const useBlackboardConnectionsMode = (key: string) => useBlackboardPreference(key, getBlackboardConnectionsMode);
