import * as I from 'Interface';

// Heart derives relation IDs from the supplied relationKey within each space.
// Reserving a key makes creation idempotent and avoids matching by translated names.
export const BLACKBOARD_LINK_KEY = 'blackboardLinks';
const BLACKBOARD_LINK_NAME = 'Blackboard connections';

export const isLinkRelation = (relation: any): boolean => Boolean(relation && !relation._empty_ && !relation.isDeleted &&
	!relation.isArchived && !relation.isHidden && !(relation.isReadonlyValue ?? relation.relationReadonlyValue) &&
	(relation.format ?? relation.relationFormat) == I.RelationType.Object &&
	Number(relation.maxCount ?? relation.relationMaxCount ?? 0) != 1);

export function isBlackboardLinkRelation (relation: any, spaceId: string): boolean {
	return isLinkRelation(relation) && relation.relationKey === BLACKBOARD_LINK_KEY && relation.spaceId === spaceId &&
		Number(relation.maxCount ?? relation.relationMaxCount ?? 0) === 0 &&
		!Relation.getArrayValue(relation.objectTypes ?? relation.relationFormatObjectTypes).length;
};

/** Read-only discovery for the board. Opening the view never creates a property. */
export function getBlackboardLinkKey (spaceId: string): string {
	const relation = S.Record.getRelationByKey(BLACKBOARD_LINK_KEY) ||
		S.Record.getRelations().find(it => it.relationKey === BLACKBOARD_LINK_KEY && it.spaceId === spaceId);
	return isBlackboardLinkRelation(relation, spaceId) ? BLACKBOARD_LINK_KEY : '';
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
	subId: string;
	recordId: string;
	targetId: string;
	add: boolean;
	readonly?: boolean;
};

const pending = new Set<string>();

/** Query the reserved property by its actual key, including records absent from the UI store. */
function ensureLinkRelation (spaceId: string, create: boolean, callback: (relation: any, error?: string) => void) {
	const filters = [ { relationKey: 'relationKey', condition: I.FilterCondition.Equal, value: BLACKBOARD_LINK_KEY } ];
	const accept = (relation: any) => {
		if (!isBlackboardLinkRelation(relation, spaceId) || !relation.id) {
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
		} else if (create) {
			C.ObjectCreateRelation({
				name: BLACKBOARD_LINK_NAME,
				relationKey: BLACKBOARD_LINK_KEY,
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

/** Read independently of the view filters and use Heart's atomic list delta operation. */
export function updateLink (params: LinkUpdate, callback: (success: boolean, linkKey?: string) => void) {
	const { rootId, subId, recordId, targetId, add, readonly } = params;
	const record = S.Detail.get(subId, recordId);
	const spaceId = record.spaceId || S.Detail.get(rootId, rootId).spaceId;
	const lock = JSON.stringify([ spaceId, recordId ]);
	const fail = (message: string) => {
		Preview.toastShow({ text: message });
		callback(false);
	};
	if (!spaceId || !canUpdateLinks(readonly, record) || !recordId || !targetId || recordId == targetId) {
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
		if (success) callback(true, BLACKBOARD_LINK_KEY);
		else fail(message || translate('blockDataviewBlackboardLinkError'));
	};
	const read = (checkTarget: boolean, cb: (source: any, target: any) => void) => {
		const ids = checkTarget ? [ recordId, targetId ] : [ recordId ];
		const keys = Array.from(new Set([ ...J.Relation.default, BLACKBOARD_LINK_KEY ]));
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
		if (source.spaceId !== spaceId || !canUpdateLinks(readonly, source) || (add && (target.spaceId !== spaceId || target.isDeleted || target.isArchived))) {
			finish(false, translate('blockDataviewBlackboardLinkPermission'));
			return;
		};
		ensureLinkRelation(spaceId, add, (relation, error) => {
			if (!relation) {
				finish(false, error);
				return;
			};
			const operation = linkOperation(BLACKBOARD_LINK_KEY, getLinks(source, BLACKBOARD_LINK_KEY), recordId, targetId, add);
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
					const values = getLinks(latest, BLACKBOARD_LINK_KEY);
					finish(values.includes(targetId) == add, translate('blockDataviewBlackboardLinkConflict'));
				});
			});
		});
	});
};
