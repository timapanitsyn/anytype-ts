import * as I from 'Interface';

const COLORS = [ 'grey', 'yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'ice', 'teal', 'lime' ];

export const cardColorRelationTypes = [ I.RelationType.Select, I.RelationType.MultiSelect ];

export const getCardColor = (record: any, relationKey: string): string => {
	const relation = relationKey ? S.Record.getRelationByKey(relationKey) : null;
	if (!relation || relation.isDeleted || relation.isArchived || relation.isHidden || !cardColorRelationTypes.includes(relation.format)) return '';
	return Relation.getOptions(record[relationKey]).find(it => !it.isArchived && !it.isDeleted && COLORS.includes(it.color))?.color || '';
};

export const getCardColorOptions = (rootId: string, blockId: string, targetId = rootId) => {
	const relations = Relation.getSetOfObjects(rootId, targetId, I.ObjectLayout.Relation).concat(S.Record.getDataviewRelations(rootId, blockId));
	const options = relations.filter(it => it && cardColorRelationTypes.includes(it.format) && !it.isHidden && !it.isDeleted && !it.isArchived);
	return U.Common.arrayUniqueObjects(options, 'relationKey').map(it => ({
		id: it.relationKey,
		name: it.name,
		object: { relationFormat: it.format, layout: I.ObjectLayout.Relation },
	}));
};

export const withCardColorKey = (keys: string[], colorRelationKey: string): string[] => colorRelationKey && !keys.includes(colorRelationKey) ? [ ...keys, colorRelationKey ] : keys;
