import React, { useRef } from 'react';
import { Cell, Icon, IconObject, ObjectName, DropTarget, SelectionTarget } from 'Component';
import * as I from 'Interface';
import { canWrite, weekRelations } from './week';
import { weekSelectionId } from '../board/drag';

interface Props extends I.ViewComponent {
	record: any;
	subId: string;
	targetId: string;
	colorRelationKey: string;
	canDrag: boolean;
	grouped?: boolean;
	onRemoveFromRow?: () => void;
	onWeekDragStart: (e: any, record: any, node: HTMLElement) => void;
};

const COLORS = [ 'grey', 'yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'ice', 'teal', 'lime' ];

const WeekCard = (props: Props) => {
	const { record, subId, targetId, colorRelationKey, canDrag, readonly, getView, rootId, block, isInline, grouped, onRemoveFromRow, onContext, onWeekDragStart } = props;
	const view = getView();
	const nodeRef = useRef<HTMLDivElement>(null);
	const relations = weekRelations(props);
	const idPrefix = `week-${targetId}`;
	const selectionId = (grouped || isInline) ? weekSelectionId(block.id, targetId, record.id) : record.id;
	const canEditTask = !readonly && !record.isReadonly && S.Block.isAllowed(record.restrictions, [ I.RestrictionObject.Details ]) && U.Object.isTaskLayout(record.layout);
	const dateRelation = S.Record.getRelationByKey(view.groupRelationKey);
	const draggable = canDrag && canWrite(readonly, dateRelation, record);
	const colorRelation = colorRelationKey ? S.Record.getRelationByKey(colorRelationKey) : null;
	const color = colorRelation && [ I.RelationType.Select, I.RelationType.MultiSelect ].includes(colorRelation.format)
		? Relation.getOptions(record[colorRelationKey]).find(it => !it.isArchived && !it.isDeleted && COLORS.includes(it.color))?.color : '';
	const cn = [ 'cardContent' ];
	if (color) {
		cn.push(`weekColor-${color}`);
	};

	const onOpen = (e: any) => {
		if ((grouped || isInline) && ((e.ctrlKey || e.metaKey || e.shiftKey) || keyboard.isSelectionClearDisabled)) return;
		U.Object.openConfig(e, record);
	};
	let content = (
		<div className={cn.join(' ')}>
			<div className="weekCardName">
			{onRemoveFromRow && <Icon name="common/close" size={14} className="removeFromRow" withBackground={true}
				tooltipParam={{ text: translate('blockDataviewCalendarRemoveFromRow') }}
				onMouseDown={e => e.stopPropagation()}
				onClick={e => { e.preventDefault(); e.stopPropagation(); onRemoveFromRow(); }} />}
				{view.hideIcon ? null : <IconObject id={`${idPrefix}-icon`} object={record} size={16} canEdit={canEditTask} noClick={true} />}
				<ObjectName object={record} />
			</div>
			{relations.map(vr => {
				const relation = S.Record.getRelationByKey(vr.relationKey);
				if (!relation) return null;
				const id = Relation.cellId(idPrefix, vr.relationKey, record.id);
				const zero = relation.format == I.RelationType.Number && record[vr.relationKey] === 0;
				return (
					<div key={vr.relationKey} className={zero ? 'weekProperty zero' : 'weekProperty'}>
						<Cell
							{...props}
							elementId={id}
							idPrefix={idPrefix}
							getRecord={() => record}
							recordId={record.id}
							relationKey={vr.relationKey}
							viewType={view.type}
							subId={subId}
							readonly={true}
							arrayLimit={2}
							withName={true}
							noInplace={true}
							iconSize={16}
							size={16}
							tooltipParam={{ text: relation.name, typeX: I.MenuDirection.Left }}
						/>
					</div>
				);
			})}
		</div>
	);

	if (grouped || isInline) {
		content = <SelectionTarget id={selectionId} type={I.SelectType.Record}>{content}</SelectionTarget>;
	};

	return (
		<div ref={nodeRef} id={`record-${targetId}`} className="record weekCard" draggable={draggable}
			{...U.Common.dataProps({ id: record.id })}
			onClick={onOpen}
			onContextMenuCapture={e => onContext(e, record.id, subId, selectionId)}
			onDoubleClick={e => e.stopPropagation()}
			onDragStart={e => {
				if (draggable) onWeekDragStart(e, record, nodeRef.current);
				else e.preventDefault();
			}}>

			{canDrag ? <DropTarget rootId={rootId} id={targetId} dropType={I.DropType.Record} viewType={view.type}>{content}</DropTarget> : content}
		</div>
	);
};

export default WeekCard;
