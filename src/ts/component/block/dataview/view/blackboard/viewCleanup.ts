import * as I from 'Interface';
import { getBlackboardConnectionProperty, isBlackboardLinkRelation } from './links';
import { getBlackboardGeometryProperty, isBlackboardGeometryRelation } from './sharedGeometry';

type RelationValidator = (relation: any, spaceId: string, key: string) => boolean;

const searchProperty = (spaceId: string, key: string, includeInactive = false): Promise<any[]> => new Promise((resolve, reject) => {
	const filters: I.Filter[] = [ { relationKey: 'relationKey', condition: I.FilterCondition.Equal, value: key } ];
	if (includeInactive) filters.push(
		{ relationKey: 'isArchived', condition: I.FilterCondition.None, value: null },
		{ relationKey: 'isDeleted', condition: I.FilterCondition.None, value: null },
	);
	C.ObjectSearch(spaceId, filters, [], J.Relation.relation, '', 0, 2, message => {
		if (message.error?.code !== 0) reject(message.error);
		else resolve(message.records || []);
	});
});

const setArchived = (id: string, archived: boolean): Promise<boolean> => new Promise(resolve => {
	// Do not cascade: other objects may link to the property or its card values.
	C.ObjectListSetIsArchived([ id ], archived, true, message => resolve(message.error?.code === 0));
});

const boardProperties = (rootId: string, blockId: string, viewId: string): [string, RelationValidator][] => [
	[ getBlackboardConnectionProperty(rootId, blockId, viewId), isBlackboardLinkRelation ],
	[ getBlackboardGeometryProperty(rootId, blockId, viewId), isBlackboardGeometryRelation ],
];

const validProperty = (relation: any, spaceId: string, key: string, validate: RelationValidator) => Boolean(
	relation?.id && relation.layout === I.ObjectLayout.Relation && !relation.isReadonly &&
	validate(relation, spaceId, key) && S.Block.isAllowed(relation.restrictions, [ I.RestrictionObject.Delete ], true)
);

async function archiveBoardProperties (spaceId: string, rootId: string, blockId: string, viewId: string) {
	const canArchive = () => U.Space.canMyParticipantWrite(spaceId) && !S.Record.getView(rootId, blockId, viewId);
	const archived: string[] = [];
	let failed = false;
	for (const [ key, validate ] of boardProperties(rootId, blockId, viewId)) {
		if (!canArchive()) break;
		try {
			const records = await searchProperty(spaceId, key);
			if (!records.length || !canArchive()) continue;
			if (records.length !== 1) {
				failed = true;
				continue;
			};
			const relation = records[0];
			if (!validProperty(relation, spaceId, key, validate)) {
				failed = true;
				continue;
			};
			if (await setArchived(relation.id, true)) archived.push(relation.id);
			else {
				failed = true;
				console.warn('[Blackboard] Could not archive property', key);
			};
		} catch (error) {
			failed = true;
			console.warn('[Blackboard] Could not look up property for cleanup', key, error);
		};
	};
	if (failed) Preview.toastShow({ text: translate('blockDataviewBlackboardCleanupFailed') });
	else if (archived.length) Preview.toastShow({ action: I.ToastAction.Archive, ids: archived });
};

const canRestoreProperties = (spaceId: string, rootId: string, blockId: string, viewId: string) => {
	const root = S.Detail.get(rootId, rootId);
	return Boolean(spaceId && rootId && blockId && viewId && root?.spaceId === spaceId && !root.isDeleted && !root.isArchived &&
		S.Record.getView(rootId, blockId, viewId) && U.Space.canMyParticipantWrite(spaceId));
};

async function restorableProperty (spaceId: string, key: string, validate: RelationValidator) {
	const records = await searchProperty(spaceId, key, true);
	if (records.length !== 1) return null;
	const relation = records[0];
	// The ordinary validators require active properties. Check the same ownership,
	// format and restrictions with only the archive flag cleared for validation.
	return relation?.isArchived === true && !relation.isDeleted && validProperty({ ...relation, isArchived: false }, spaceId, key, validate) ? relation : null;
};

/** Read-only discovery for a view restored through native Undo or history. */
export async function detectArchivedBoardProperties (spaceId: string, rootId: string, blockId: string, viewId: string): Promise<boolean> {
	const canRestore = () => canRestoreProperties(spaceId, rootId, blockId, viewId);
	for (const [ key, validate ] of boardProperties(rootId, blockId, viewId)) {
		if (!canRestore()) return false;
		try {
			if (await restorableProperty(spaceId, key, validate) && canRestore()) return true;
		} catch (error) {
			console.warn('[Blackboard] Could not look up archived property', key, error);
		};
	};
	return false;
};

/** Only called following a deliberate restore action on an existing board. */
export async function restoreArchivedBoardProperties (spaceId: string, rootId: string, blockId: string, viewId: string): Promise<boolean> {
	const canRestore = () => canRestoreProperties(spaceId, rootId, blockId, viewId);
	const restored: string[] = [];
	let failed = false;
	for (const [ key, validate ] of boardProperties(rootId, blockId, viewId)) {
		if (!canRestore()) return false;
		try {
			const relation = await restorableProperty(spaceId, key, validate);
			if (!canRestore()) return false;
			if (relation) {
				if (await setArchived(relation.id, false)) restored.push(relation.id);
				else failed = true;
			};
		} catch (error) {
			failed = true;
			console.warn('[Blackboard] Could not restore property', key, error);
		};
	};
	if (restored.length) Preview.toastShow({ action: I.ToastAction.Restore, ids: restored });
	return Boolean(restored.length && !failed && canRestore());
};

/** Native view removal is undoable. Move its owned properties to the Bin so they can be restored. */
export function removeViewWithBlackboardCleanup (rootId: string, blockId: string, viewId: string, onRemoved: () => void) {
	const spaceId = S.Detail.get(rootId, rootId).spaceId;
	const canCleanup = Boolean(rootId && blockId && viewId && spaceId && S.Record.getView(rootId, blockId, viewId) && U.Space.canMyParticipantWrite(spaceId));
	C.BlockDataviewViewDelete(rootId, blockId, viewId, message => {
		if (message.error?.code !== 0) return;
		if (canCleanup) void archiveBoardProperties(spaceId, rootId, blockId, viewId);
		onRemoved();
	});
};
