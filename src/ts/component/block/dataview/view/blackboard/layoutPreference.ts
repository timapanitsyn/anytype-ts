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

export const useBlackboardLayout = (key: string) => {
	const subscribe = useCallback((listener: () => void) => {
		const onChange = (event: CustomEvent<string>) => {
			if (event.detail === key) listener();
		};
		window.addEventListener(layoutEvent, onChange);
		return () => window.removeEventListener(layoutEvent, onChange);
	}, [ key ]);
	const snapshot = () => isBlackboardEnabled(key);
	return useSyncExternalStore(subscribe, snapshot, snapshot);
};
