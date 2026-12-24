import React from 'react';
import { Cell, IconObject, ObjectName } from 'Component';
import * as I from 'Interface';
import { useCardTitleTooltip } from '../cardTitleTooltip';

export interface BlackboardCardProps {
	rootId: string;
	blockId: string;
	subId: string;
	record: any;
	relationKeys: string[];
	viewProps: I.ViewComponent;
	preview?: boolean;
};

export const getBlackboardCardRelations = (relationKeys: string[]) => relationKeys.filter(key => {
	if (key === 'name') return false;
	const relation = S.Record.getRelationByKey(key);
	return relation && !relation.isDeleted && !relation.isArchived && !relation.isHidden;
});

const BlackboardCard = ({ rootId, subId, record, relationKeys, viewProps, preview = false }: BlackboardCardProps) => {
	const tooltip = useCardTitleTooltip('.name');
	const { getView, block, isInline } = viewProps;
	const view = getView();
	const idPrefix = `blackboard-${subId}${preview ? '-drawer' : ''}`;
	return (
		<div className="blackboardCardContent">
			<div className="blackboardCardName" onMouseMove={tooltip.onMouseMove} onMouseOut={tooltip.onMouseOut} onMouseDownCapture={tooltip.clear}>
				{view?.hideIcon ? null : <IconObject object={record} size={20} canEdit={false} noClick={true} />}
				<ObjectName object={record} />
			</div>
			<div className="blackboardCardFields" onWheel={e => { if (e.currentTarget.scrollHeight > e.currentTarget.clientHeight) e.stopPropagation(); }}>
				{getBlackboardCardRelations(relationKeys).map(key => {
					const id = Relation.cellId(idPrefix, key, record.id);
					return (
						<div className="blackboardCardProperty" key={key}>
							<Cell
								rootId={rootId} block={block} subId={subId} isInline={isInline}
								getView={getView} getRecord={() => S.Detail.get(subId, record.id)}
								elementId={id} idPrefix={idPrefix} recordId={record.id} relationKey={key}
								viewType={I.ViewType.Graph} readonly={true} noInplace={true}
								iconSize={16} size={16} arrayLimit={2}
							/>
						</div>
					);
				})}
			</div>
		</div>
	);
};

export default BlackboardCard;
