import * as I from 'Interface';
import { canWrite } from '../calendar/week';

export const isLinkRelation = (relation: any): boolean => Boolean(relation && !relation._empty_ && !relation.isDeleted &&
	!relation.isArchived && !relation.isHidden && !(relation.isReadonlyValue ?? relation.relationReadonlyValue) &&
	(relation.format ?? relation.relationFormat) == I.RelationType.Object &&
	Number(relation.maxCount ?? relation.relationMaxCount ?? 0) != 1);

export function getLinks (record: any, nextKey: string): string[] {
	const value = record?.[nextKey];
	return Array.isArray(value) ? value.filter(id => typeof id == 'string' && id) : typeof value == 'string' && value ? [ value ] : [];
};

export const canUpdateLinks = (readonly: boolean, relation: any, record: any) => Boolean(
	isLinkRelation(relation) && canWrite(readonly, relation, record) && !record.isArchived && !record.isDeleted && U.Space.canMyParticipantWrite(record.spaceId)
);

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
	nextKey: string;
	targetId: string;
	add: boolean;
	readonly?: boolean;
};

const pending = new Set<string>();

/** Read the source by ID independently of the view filters. Use Heart's list delta operation. */
export function updateLink (params: LinkUpdate, callback: (success: boolean) => void) {
	const { rootId, subId, recordId, nextKey, targetId, add, readonly } = params;
	const relation = S.Record.getRelationByKey(nextKey);
	const record = S.Detail.get(subId, recordId);
	const spaceId = record.spaceId || S.Detail.get(rootId, rootId).spaceId;
	const lock = JSON.stringify([ spaceId, recordId, nextKey ]);
	const fail = (message?: string) => {
		Preview.toastShow({ text: message || translate('blockDataviewBlackboardLinkError') });
		callback(false);
	};
	if (!spaceId || pending.has(lock) || !canUpdateLinks(readonly, relation, record) || recordId == targetId) {
		fail();
		return;
	};
	pending.add(lock);
	const finish = (success: boolean, message?: string) => {
		pending.delete(lock);
		if (success) callback(true);
		else fail(message);
	};
	const read = (checkTarget: boolean, cb: (source: any, target: any) => void) => {
		const ids = checkTarget ? [ recordId, targetId ] : [ recordId ];
		const keys = Array.from(new Set([ ...J.Relation.default, nextKey ]));
		C.ObjectSearch(spaceId, [ { relationKey: 'id', condition: I.FilterCondition.In, value: ids } ], [], keys, '', 0, ids.length, message => {
			const source = message.records?.find(r => r.id == recordId);
			const target = message.records?.find(r => r.id == targetId);
			if (message.error?.code || !source || (checkTarget && !target)) {
				finish(false, message.error?.description);
				return;
			};
			cb(source, target);
		});
	};
	read(add, (source, target) => {
		const currentRelation = S.Record.getRelationByKey(nextKey);
		const objectTypes = Relation.getArrayValue(currentRelation?.objectTypes);
		if (!canUpdateLinks(readonly, currentRelation, source) || (add && (target.isDeleted || target.isArchived ||
			(objectTypes.length && !objectTypes.some(id => Relation.getArrayValue(target.type).includes(id)))))) {
			finish(false);
			return;
		};
		const operation = linkOperation(nextKey, getLinks(source, nextKey), recordId, targetId, add, currentRelation.maxCount);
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
				const values = getLinks(latest, nextKey);
				finish(values.includes(targetId) == add, translate('blockDataviewBlackboardLinkConflict'));
			});
		});
	});
};
