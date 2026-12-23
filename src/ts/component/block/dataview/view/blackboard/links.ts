import * as I from 'Interface';
import sha1 from 'sha1';

// Heart derives relation IDs from the supplied relationKey within each space.
// Reserving a key makes creation idempotent and avoids matching by translated names.
export const BLACKBOARD_LINK_KEY = 'blackboardLinks';
const BLACKBOARD_LINK_NAME = 'Blackboard connections';
const BOARD_LINK_PREFIX = 'blackboardLinksBoard';

// Heart's unique keys are space-scoped and use a dash as their separator.
// The board property therefore uses a stable, delimiter-free digest of the board's IDs.
export const getBlackboardConnectionProperty = (rootId: string, blockId: string, viewId: string): string => (
	`${BOARD_LINK_PREFIX}${sha1(JSON.stringify([ rootId, blockId, viewId ]))}`
);

export const isBlackboardLinkKey = (key: string): boolean => key === BLACKBOARD_LINK_KEY || /^blackboardLinksBoard[0-9a-f]{40}$/.test(key);

const getLinkName = (key: string, viewName?: string) => {
	if (key === BLACKBOARD_LINK_KEY) return BLACKBOARD_LINK_NAME;
	const suffix = key.slice(BOARD_LINK_PREFIX.length, BOARD_LINK_PREFIX.length + 6);
	return `${BLACKBOARD_LINK_NAME} · ${viewName?.trim() ? `${viewName.trim()} (${suffix})` : suffix}`;
};

export const isLinkRelation = (relation: any): boolean => Boolean(relation && !relation._empty_ && !relation.isDeleted &&
	!relation.isArchived && !relation.isHidden && !(relation.isReadonlyValue ?? relation.relationReadonlyValue) &&
	(relation.format ?? relation.relationFormat) == I.RelationType.Object &&
	Number(relation.maxCount ?? relation.relationMaxCount ?? 0) != 1);

export function isBlackboardLinkRelation (relation: any, spaceId: string, linkKey = BLACKBOARD_LINK_KEY): boolean {
	return isBlackboardLinkKey(linkKey) && isLinkRelation(relation) && relation.relationKey === linkKey && relation.spaceId === spaceId &&
		Number(relation.maxCount ?? relation.relationMaxCount ?? 0) === 0 &&
		!Relation.getArrayValue(relation.objectTypes ?? relation.relationFormatObjectTypes).length;
};

/** Read-only discovery for the board. Opening the view never creates a property. */
export function getBlackboardLinkKey (spaceId: string, linkKey = BLACKBOARD_LINK_KEY): string {
	if (!isBlackboardLinkKey(linkKey)) return '';
	const relation = S.Record.getRelationByKey(linkKey) ||
		S.Record.getRelations().find(it => it.relationKey === linkKey && it.spaceId === spaceId);
	return isBlackboardLinkRelation(relation, spaceId, linkKey) ? linkKey : '';
};

export function getLinks (record: any, nextKey: string): string[] {
	const value = record?.[nextKey];
	return Array.isArray(value) ? value.filter(id => typeof id == 'string' && id) : typeof value == 'string' && value ? [ value ] : [];
};

export const canUpdateLinks = (readonly: boolean, record: any) => Boolean(!readonly && record && !record._empty_ &&
	!record.isReadonly && !record.isArchived && !record.isDeleted && record.spaceId && U.Space.canMyParticipantWrite(record.spaceId) &&
	S.Block.isAllowed(record.restrictions, [ I.RestrictionObject.Details ], true));

export function linkOperation (key: string, values: string[], sourceId: string, targetId: string, add: boolean, maxCount = 0) {
	if (!key || !sourceId || !targetId || sourceId == targetId) return null;
	const exists = values.includes(targetId);
	if (exists == add) return {};
	if (add && maxCount && values.length >= maxCount) return null;
	return { relationKey: key, [add ? 'add' : 'remove']: [ targetId ] };
};

interface LinkUpdate {
	rootId: string;
	blockId: string;
	viewId?: string;
	subId: string;
	recordId: string;
	targetId: string;
	add: boolean;
	readonly?: boolean;
	spaceId?: string;
	silent?: boolean;
	linkKey: string;
	viewName?: string;
};

const pending = new Set<string>();

/** Query the reserved property by its actual key, including records absent from the UI store. */
function ensureLinkRelation (spaceId: string, linkKey: string, viewName: string, create: boolean, canWrite: () => boolean, callback: (relation: any, error?: string) => void) {
	// Include archived/deleted definitions to prevent stale writes recreating a removed board property.
	const filters = [
		{ relationKey: 'relationKey', condition: I.FilterCondition.Equal, value: linkKey },
		{ relationKey: 'isArchived', condition: I.FilterCondition.None, value: null },
		{ relationKey: 'isDeleted', condition: I.FilterCondition.None, value: null },
	];
	const accept = (relation: any) => {
		if (!isBlackboardLinkRelation(relation, spaceId, linkKey) || !relation.id) {
			callback(null, translate('blockDataviewBlackboardLinkInvalidProperty'));
			return;
		};
		// Use the same subscription as the native property editor, so the canvas sees the key immediately.
		S.Detail.update(U.Subscription.spaceSubId(J.Constant.subId.relation, spaceId), { id: relation.id, details: relation }, false);
		callback(relation);
	};
	C.ObjectSearch(spaceId, filters, [], J.Relation.relation, '', 0, 2, message => {
		if (message.error?.code) {
			callback(null, message.error.description || translate('blockDataviewBlackboardLinkReadProperty'));
			return;
		};
		const records = message.records || [];
		if (records.length > 1) {
			callback(null, translate('blockDataviewBlackboardLinkInvalidProperty'));
		} else if (records.length) {
			accept(records[0]);
		} else if (create && canWrite()) {
			C.ObjectCreateRelation({
				name: getLinkName(linkKey, viewName),
				relationKey: linkKey,
				relationFormat: I.RelationType.Object,
				relationFormatObjectTypes: [],
				relationMaxCount: 0,
			}, spaceId, result => {
				if (result.error?.code) {
					callback(null, result.error.description || translate('blockDataviewBlackboardLinkCreateProperty'));
					return;
				};
				accept(result.details);
			});
		} else {
			callback(null, translate('blockDataviewBlackboardLinkReadProperty'));
		};
	});
};

// The initial migration must validate the source relation before interpreting
// values as object IDs, even when the relation subscription is still loading.
export function readLegacyLinkRelation (spaceId: string): Promise<boolean> {
	return new Promise(resolve => {
		const filters = [ { relationKey: 'relationKey', condition: I.FilterCondition.Equal, value: BLACKBOARD_LINK_KEY } ];
		C.ObjectSearch(spaceId, filters, [], J.Relation.relation, '', 0, 2, message => {
			const records = message.records || [];
			resolve(!message.error?.code && records.length === 1 && isBlackboardLinkRelation(records[0], spaceId));
		});
	});
};
/** Read independently of the view filters and use Heart's atomic list delta operation. */
export function updateLink (params: LinkUpdate, callback: (success: boolean, linkKey?: string) => void) {
	const { rootId, blockId, viewId, subId, recordId, targetId, add, readonly, linkKey, viewName = '' } = params;
	const viewExists = () => !viewId || (linkKey === getBlackboardConnectionProperty(rootId, blockId, viewId) && Boolean(S.Record.getView(rootId, blockId, viewId)));
	// Migration supplies the snapshot's space even if its cards are now filtered out.
	const record = params.spaceId ? null : S.Detail.get(subId, recordId);
	const spaceId = params.spaceId || record?.spaceId || S.Detail.get(rootId, rootId).spaceId;
	const lock = JSON.stringify([ spaceId, recordId ]);
	const fail = (message: string) => {
		if (!params.silent) Preview.toastShow({ text: message });
		callback(false);
	};
	if (!isBlackboardLinkKey(linkKey) || linkKey === BLACKBOARD_LINK_KEY) {
		fail(translate('blockDataviewBlackboardLinkInvalidProperty'));
		return;
	};
	if (!spaceId || readonly || !viewExists() || !U.Space.canMyParticipantWrite(spaceId) || (!params.spaceId && !canUpdateLinks(readonly, record)) || !recordId || !targetId || recordId == targetId) {
		fail(translate('blockDataviewBlackboardLinkPermission'));
		return;
	};
	if (pending.has(lock)) {
		fail(translate('blockDataviewBlackboardLinkBusy'));
		return;
	};
	pending.add(lock);
	const finish = (success: boolean, message?: string) => {
		pending.delete(lock);
		if (success) callback(true, linkKey);
		else fail(message || translate('blockDataviewBlackboardLinkError'));
	};
	const read = (checkTarget: boolean, cb: (source: any, target: any) => void) => {
		const ids = checkTarget ? [ recordId, targetId ] : [ recordId ];
		const keys = Array.from(new Set([ ...J.Relation.default, linkKey ]));
		C.ObjectSearch(spaceId, [ { relationKey: 'id', condition: I.FilterCondition.In, value: ids } ], [], keys, '', 0, ids.length, message => {
			const source = message.records?.find(r => r.id == recordId);
			const target = message.records?.find(r => r.id == targetId);
			if (message.error?.code || !source || (checkTarget && !target)) {
				finish(false, message.error?.description || translate('blockDataviewBlackboardLinkReadCards'));
				return;
			};
			cb(source, target);
		});
	};
	read(add, (source, target) => {
		if (!viewExists() || source.spaceId !== spaceId || !canUpdateLinks(readonly, source) || (add && (target.spaceId !== spaceId || target.isDeleted || target.isArchived))) {
			finish(false, translate('blockDataviewBlackboardLinkPermission'));
			return;
		};
		ensureLinkRelation(spaceId, linkKey, viewName, add, viewExists, (relation, error) => {
			if (!relation || !viewExists()) {
				finish(false, error);
				return;
			};
			const operation = linkOperation(linkKey, getLinks(source, linkKey), recordId, targetId, add);
			if (!operation) {
				finish(false);
				return;
			};
			if (!Object.keys(operation).length) {
				finish(true);
				return;
			};
			C.ObjectListModifyDetailValues([ recordId ], [ operation ], message => {
				if (message.error?.code) {
					finish(false, message.error.description);
					return;
				};
				read(false, latest => {
					const values = getLinks(latest, linkKey);
					finish(values.includes(targetId) == add, translate('blockDataviewBlackboardLinkConflict'));
				});
			});
		});
	});
};
