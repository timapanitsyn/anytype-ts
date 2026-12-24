import React, { useRef, useState } from 'react';
import { Cell, IconObject, ObjectName } from 'Component';
import * as I from 'Interface';
import { canWrite } from '../calendar/week';
import { useCardTitleTooltip } from '../cardTitleTooltip';

export interface BlackboardCardProps {
	rootId: string;
	blockId: string;
	subId: string;
	record: any;
	relationKeys: string[];
	readonly: boolean;
	viewProps: I.ViewComponent;
	preview?: boolean;
};

export const getBlackboardCardRelations = (relationKeys: string[]) => relationKeys.filter(key => {
	if (key === 'name') return false;
	const relation = S.Record.getRelationByKey(key);
	return relation && !relation.isDeleted && !relation.isArchived && !relation.isHidden;
});

const BlackboardCard = ({ rootId, subId, record, relationKeys, readonly, viewProps, preview = false }: BlackboardCardProps) => {
	const [ revision, setRevision ] = useState(0);
	const cells = useRef(new Map<string, I.CellRef>());
	const tooltip = useCardTitleTooltip('.name');
	const { getView, block, isInline } = viewProps;
	const view = getView();
	const idPrefix = `blackboard-${subId}${preview ? '-drawer' : ''}`;
	const cannotEdit = preview || readonly || !U.Space.canMyParticipantWrite(record.spaceId) || record.isArchived || record.isDeleted;

	const onCellChange = (id: string, key: string, value: any, callback?: (message: any) => void) => {
		const relation = S.Record.getRelationByKey(key);
		const current = S.Detail.get(subId, id);
		if (!canWrite(cannotEdit, relation, current) || !U.Space.canMyParticipantWrite(current.spaceId) || current.isArchived || current.isDeleted) return;
		value = Relation.formatValue(relation, value, true);
		const finish = (message: any) => {
			if (message.error?.code) {
				Preview.toastShow({ text: message.error.description || translate('blockDataviewBlackboardEditError') });
				S.Menu.closeAll(J.Menu.cell);
				setRevision(i => i + 1);
				return;
			};
			callback?.(message);
		};
		// Use the card's subscription and wait for Heart's authoritative update.
		C.ObjectListSetDetails([ id ], [ { key, value } ], finish);
	};

	return (
		<div className="blackboardCardContent">
			<div className="blackboardCardName" onMouseMove={tooltip.onMouseMove} onMouseOut={tooltip.onMouseOut} onMouseDownCapture={tooltip.clear}>
				{view?.hideIcon ? null : <IconObject object={record} size={20} canEdit={false} noClick={true} />}
				<ObjectName object={record} />
			</div>
			<div className="blackboardCardFields" onWheel={e => { if (e.currentTarget.scrollHeight > e.currentTarget.clientHeight) e.stopPropagation(); }}>
			{getBlackboardCardRelations(relationKeys).map(key => {
					const relation = S.Record.getRelationByKey(key);
					const editable = canWrite(cannotEdit, relation, record);
					const id = Relation.cellId(idPrefix, key, record.id);
					return (
						<div className="blackboardCardProperty" key={key}>
							<Cell
								key={revision} rootId={rootId} block={block} subId={subId} isInline={isInline}
								getView={getView} getRecord={() => S.Detail.get(subId, record.id)}
								elementId={id} idPrefix={idPrefix} recordId={record.id} relationKey={key}
								viewType={I.ViewType.Graph} readonly={!editable} noInplace={true} dismissOnPointerDown={!preview}
								iconSize={16} size={16} arrayLimit={2}
								tooltipParam={{ text: relation.name, typeX: I.MenuDirection.Left }}
								ref={ref => { if (ref) cells.current.set(key, ref); else cells.current.delete(key); }}
								onCellChange={preview ? undefined : onCellChange}
								onClick={preview ? undefined : e => {
									e.stopPropagation();
									if (U.Common.checkAuxButton(e) || e.shiftKey) return;
									cells.current.get(key)?.onClick?.(e);
								}}
							/>
						</div>
					);
				})}
			</div>
		</div>
	);
};

export default BlackboardCard;
