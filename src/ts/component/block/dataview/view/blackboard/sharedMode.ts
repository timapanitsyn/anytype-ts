import * as I from 'Interface';
import { canUpdateLinks, canWriteBlackboardView, getBlackboardConnectionProperty } from './links';

export const getBlackboardLayoutProperty = (rootId: string, blockId: string, viewId: string): string =>
	'blackboardLayoutBoard' + getBlackboardConnectionProperty(rootId, blockId, viewId).slice(-40);
export const isBlackboardLayoutKey = (key: string): boolean => /^blackboardLayoutBoard[0-9a-f]{40}$/.test(key);

export const isBlackboardLayoutRelation = (relation: any, spaceId: string, key: string): boolean => Boolean(
	isBlackboardLayoutKey(key) && relation?.id && !relation._empty_ && !relation.isDeleted &&
	!relation.isArchived && !relation.isHidden && !(relation.isReadonlyValue ?? relation.relationReadonlyValue) &&
	relation.spaceId === spaceId && relation.relationKey === key && relation.layout === I.ObjectLayout.Relation &&
	(relation.format ?? relation.relationFormat) === I.RelationType.LongText &&
	Number(relation.maxCount ?? relation.relationMaxCount ?? 0) === 0 &&
	!Relation.getArrayValue(relation.objectTypes ?? relation.relationFormatObjectTypes).length
);

export function markerAddress (key: string) {
	const [, spaceId, rootId, blockId, viewId] = JSON.parse(key.slice('blackboard:'.length));
	return { spaceId, rootId, blockId, viewId, property: getBlackboardLayoutProperty(rootId, blockId, viewId) };
};
type MarkerAddress = ReturnType<typeof markerAddress>;
type Mode = 'enabled' | 'disabled' | '';

const markerValue = ({ rootId, blockId, viewId }: MarkerAddress, enabled: boolean) =>
	JSON.stringify([ 1, rootId, blockId, viewId, enabled ]);
const modeOf = (address: MarkerAddress, value: any): Mode =>
	value === markerValue(address, true) ? 'enabled' : value === markerValue(address, false) ? 'disabled' : '';
const absent = (value: any) => value == null || value === '';
const cachedValue = ({ rootId, property }: MarkerAddress) =>
	S.Detail?.getRaw?.(rootId, rootId, [ property ])?.[property];

export const hasCurrentBlackboardMode = (key: string): boolean => {
	const address = markerAddress(key);
	return Boolean(modeOf(address, cachedValue(address)));
};

/** The old block field is a read-only compatibility source. The root property wins. */
export function getSharedBlackboardMode (key: string): Mode {
	const address = markerAddress(key);
	const { rootId, blockId, viewId } = address;
	const value = cachedValue(address);
	if (!absent(value)) return modeOf(address, value);
	return modeOf(address, S.Block?.getLeaf(rootId, blockId)?.fields?.['blackboardLayout:' + viewId]);
};

function canWrite (address: MarkerAddress, readonly = false, root = S.Detail?.get(address.rootId, address.rootId)): boolean {
	return Boolean(root?.id === address.rootId && root.spaceId === address.spaceId && canUpdateLinks(readonly, root) &&
		canWriteBlackboardView({ ...address, readonly }));
};

export function canPublishBlackboardMode (key: string, readonly = false): boolean {
	const address = markerAddress(key);
	const value = cachedValue(address);
	return canWrite(address, readonly) && (absent(value) || Boolean(modeOf(address, value)));
};

function search (spaceId: string, filter: I.Filter, keys: string[]): Promise<any[]> {
	const filters: I.Filter[] = [ filter ];
	if (filter.relationKey === 'relationKey') filters.push(
		{ relationKey: 'isArchived', condition: I.FilterCondition.None, value: null },
		{ relationKey: 'isDeleted', condition: I.FilterCondition.None, value: null },
	);
	return new Promise((resolve, reject) => {
		C.ObjectSearch(spaceId, filters, [], keys, '', 0, 2, message => {
			if (message?.error?.code || message?.error?.transport || !Array.isArray(message?.records)) reject(new Error(message?.error?.description || 'Unable to read Blackboard layout'));
			else resolve(message.records);
		});
	});
};

async function ensureRelation (address: MarkerAddress): Promise<boolean> {
	const { spaceId, property } = address;
	const lookup = () => search(spaceId, { relationKey: 'relationKey', condition: I.FilterCondition.Equal, value: property }, J.Relation.relation);
	let records = await lookup();
	if (!records.length) {
		if (!canWrite(address)) return false;
		await new Promise<void>(resolve => {
			C.ObjectCreateRelation({
				name: 'Blackboard layout · ' + property.slice(-40, -34),
				relationKey: property, relationFormat: I.RelationType.LongText,
				relationMaxCount: 0, relationFormatObjectTypes: [],
			}, spaceId, () => resolve());
		});
		records = await lookup();
	};
	const relation = records.length === 1 ? records[0] : null;
	if (!isBlackboardLayoutRelation(relation, spaceId, property)) return false;
	S.Detail.update(U.Subscription.spaceSubId(J.Constant.subId.relation, spaceId), { id: relation.id, details: relation }, false);
	return true;
};

/** One marker per view on its root object, so simultaneous edits to other view markers are independent. */
export async function writeBlackboardMode (address: MarkerAddress, enabled: boolean, onlyIfAbsent: boolean): Promise<boolean> {
	const { rootId, property, spaceId } = address;
	const read = async () => {
		const records = await search(spaceId, { relationKey: 'id', condition: I.FilterCondition.Equal, value: rootId }, [ ...new Set([ ...J.Relation.default, property ]) ]);
		const root = records.length === 1 ? records[0] : null;
		return canWrite(address, false, root) ? root : null;
	};
	const valid = (root: any) => root && (absent(root[property]) || modeOf(address, root[property]));
	if (!canWrite(address)) return false;
	const initial = await read();
	if (!valid(initial) || !await ensureRelation(address)) return false;
	const source = await read();
	if (!valid(source) || !canWrite(address)) return false;
	const value = markerValue(address, enabled);
	let latest = source;
	if ((absent(source[property]) || !onlyIfAbsent) && source[property] !== value) {
		// Read back even if the response is lost, without replaying the write.
		await new Promise<void>(resolve => C.ObjectListSetDetails([ rootId ], [ { key: property, value } ], () => resolve()));
		latest = await read();
		if (!latest || latest[property] !== value) return false;
	};
	if (!canWrite(address)) return false;
	const cached = cachedValue(address);
	if (absent(cached) || cached === source[property] || cached === latest[property]) {
		S.Detail.update(rootId, { id: rootId, details: { [property]: latest[property] } }, false);
	};
	return true;
};
