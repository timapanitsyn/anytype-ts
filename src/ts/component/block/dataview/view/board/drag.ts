export function cardInstanceId (groupId: string, recordId: string): string {
	return `board:${groupId}:${recordId}`;
};

export function boardSelectionId (blockId: string, groupId: string, recordId: string): string {
	return `board:${blockId}:${groupId}:${recordId}`;
};

export function weekSelectionId (blockId: string, targetId: string, recordId: string): string {
	return `week:${blockId}:${targetId}:${recordId}`;
};

export function inlineSelectionId (blockId: string, recordId: string): string {
	return `inline:${blockId}:${recordId}`;
};

export function getSelectionObjectId (id: string): string {
	const parts = id.split(':');
	if (parts.length == 3 && parts[0] == 'inline') {
		return parts[2];
	};
	return parts.length == 4 && [ 'board', 'week' ].includes(parts[0]) ? parts[3] : id;
};

export function getContextRecordInstances (clicked: string, selected: string[], recordIds: string[]): string[] {
	if (!recordIds.includes(getSelectionObjectId(clicked))) return [];
	if (!selected.includes(clicked)) return [ clicked ];
	const parts = clicked.split(':');
	const scope = parts[0] == 'board' && parts.length == 4 ? parts.slice(0, 3) :
		([ 'week', 'inline' ].includes(parts[0]) ? parts.slice(0, 2) : []);
	const prefix = scope.length ? scope.join(':') + ':' : '';
	const available = new Set(recordIds);
	return selected.filter(instance => (prefix ? instance.startsWith(prefix) : getSelectionObjectId(instance) == instance) &&
		available.has(getSelectionObjectId(instance)));
};

export function getBoardSelection (id: string) {
	const parts = id.split(':');
	return parts.length == 4 && parts[0] == 'board' ? { blockId: parts[1], groupId: parts[2], recordId: parts[3] } : null;
};

export type LinkAction = 'move' | 'add' | 'remove';

export function changeLinks (values: string[], source: string, target: string, action: LinkAction, maxCount = 0): string[] | null {
	if (source ? !values.includes(source) : values.length > 0) {
		return null;
	};
	if (action == 'remove') {
		return source ? values.filter(it => it != source) : null;
	};
	if (source == target) {
		return values;
	};
	if (action == 'add' && (!source || !target)) {
		return null;
	};
	const remaining = action == 'move' ? values.filter(it => it != source) : values.slice();
	if (!target && remaining.length) {
		return null;
	};
	const next = target && !remaining.includes(target) ? remaining.concat(target) : remaining;
	return maxCount && next.length > maxCount ? null : next;
};

// Resolve the captured insertion edge against the destination's latest ordered IDs.
export function insertAtEdge (ids: string[], recordIds: string[], anchor: string, before: boolean): string[] | null {
	const moving = new Set(recordIds);
	const remaining = ids.filter(it => !moving.has(it));
	let index = remaining.length;
	if (anchor) {
		if (moving.has(anchor)) {
			const originalIndex = ids.indexOf(anchor);
			if (originalIndex < 0) return null;
			index = ids.slice(0, originalIndex).filter(it => !moving.has(it)).length;
		} else {
			index = remaining.indexOf(anchor);
			if (index < 0) return null;
			if (!before) index++;
		};
	};
	remaining.splice(index, 0, ...recordIds);
	return remaining;
};
