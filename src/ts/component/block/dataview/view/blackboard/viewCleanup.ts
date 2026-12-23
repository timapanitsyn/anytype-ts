import * as I from 'Interface';
import { canWriteBlackboardView, getBlackboardConnectionProperty, isBlackboardLinkRelation } from './links';
import { getBlackboardGeometryProperty, isBlackboardGeometryRelation } from './sharedGeometry';
import { getBlackboardLayoutProperty, isBlackboardLayoutRelation } from './sharedMode';

type RelationValidator = (relation: any, spaceId: string, key: string) => boolean;

const searchProperty = (spaceId: string, key: string, includeInactive = false): Promise<any[]> => new Promise((resolve, reject) => {
	const filters: I.Filter[] = [ { relationKey: 'relationKey', condition: I.FilterCondition.Equal, value: key } ];
	if (includeInactive) filters.push(
		{ relationKey: 'isArchived', condition: I.FilterCondition.None, value: null },
		{ relationKey: 'isDeleted', condition: I.FilterCondition.None, value: null },
	);
	C.ObjectSearch(spaceId, filters, [], J.Relation.relation, '', 0, 2, message => {
		if (message?.error?.code !== 0 || message?.error?.transport || !Array.isArray(message?.records)) reject(message?.error);
		else resolve(message.records);
	});
});

const setArchived = (id: string, archived: boolean): Promise<void> => new Promise(resolve => {
	// Do not cascade: other objects may link to the property or its card values.
	C.ObjectListSetIsArchived([ id ], archived, true, () => resolve());
});

const boardProperties = (rootId: string, blockId: string, viewId: string): [string, RelationValidator][] => [
	[ getBlackboardConnectionProperty(rootId, blockId, viewId), isBlackboardLinkRelation ],
	[ getBlackboardGeometryProperty(rootId, blockId, viewId), isBlackboardGeometryRelation ],
	[ getBlackboardLayoutProperty(rootId, blockId, viewId), isBlackboardLayoutRelation ],
];

const validProperty = (relation: any, spaceId: string, key: string, validate: RelationValidator) => Boolean(
	relation?.id && relation.layout === I.ObjectLayout.Relation && !relation.isReadonly &&
	validate(relation, spaceId, key) && S.Block.isAllowed(relation.restrictions, [ I.RestrictionObject.Delete ], true)
);

async function archiveBoardProperties (spaceId: string, rootId: string, blockId: string, viewId: string) {
	const canArchive = () => {
		const root = S.Detail.get(rootId, rootId);
		return root?.spaceId === spaceId && !root.isArchived && !root.isDeleted && U.Space.canMyParticipantWrite(spaceId) &&
			S.Block.checkFlags(rootId, blockId, [ I.RestrictionDataview.View ]) && !S.Record.getView(rootId, blockId, viewId);
	};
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
			await setArchived(relation.id, true);
			if (await verifyArchiveState(spaceId, key, relation.id, true, validate)) archived.push(relation.id);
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
		canWriteBlackboardView({ spaceId, rootId, blockId, viewId }));
};

async function findProperty (spaceId: string, key: string, validate: RelationValidator) {
	const records = await searchProperty(spaceId, key, true);
	if (!records.length) return null;
	if (records.length !== 1) throw new Error('Ambiguous Blackboard property');
	const relation = records[0];
	// The ordinary validators require active properties. Check the same ownership,
	// format and restrictions with only the archive flag cleared for validation.
	if (!validProperty({ ...relation, isArchived: false }, spaceId, key, validate)) throw new Error('Invalid Blackboard property');
	return relation;
};

async function verifyArchiveState (spaceId: string, key: string, id: string, archived: boolean, validate: RelationValidator): Promise<boolean> {
	const relation = await findProperty(spaceId, key, validate);
	return relation?.id === id && Boolean(relation.isArchived) === archived;
};

/** Read-only discovery for a view restored through native Undo or history. */
export async function detectArchivedBoardProperties (spaceId: string, rootId: string, blockId: string, viewId: string): Promise<boolean> {
	const canRestore = () => canRestoreProperties(spaceId, rootId, blockId, viewId);
	for (const [ key, validate ] of boardProperties(rootId, blockId, viewId)) {
		if (!canRestore()) return false;
		try {
			const relation = await findProperty(spaceId, key, validate);
			if (relation?.isArchived && canRestore()) return true;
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
	let found = false;
	let failed = false;
	for (const [ key, validate ] of boardProperties(rootId, blockId, viewId)) {
		if (!canRestore()) return false;
		try {
			const relation = await findProperty(spaceId, key, validate);
			if (!canRestore()) return false;
			if (relation) {
				found = true;
				if (relation.isArchived) {
					await setArchived(relation.id, false);
					if (await verifyArchiveState(spaceId, key, relation.id, false, validate)) restored.push(relation.id);
					else failed = true;
				};
			};
		} catch (error) {
			failed = true;
			console.warn('[Blackboard] Could not restore property', key, error);
		};
	};
	if (restored.length) Preview.toastShow({ action: I.ToastAction.Restore, ids: restored });
	return Boolean(found && !failed && canRestore());
};

/** Native view removal is undoable. Move its owned properties to the Bin so they can be restored. */
export function removeViewWithBlackboardCleanup (rootId: string, blockId: string, viewId: string, onRemoved: () => void) {
	const spaceId = S.Detail.get(rootId, rootId)?.spaceId;
	const canCleanup = canWriteBlackboardView({ spaceId, rootId, blockId, viewId });
	C.BlockDataviewViewDelete(rootId, blockId, viewId, message => {
		if (message.error?.code !== 0) return;
		if (canCleanup) void archiveBoardProperties(spaceId, rootId, blockId, viewId);
		onRemoved();
	});
};
