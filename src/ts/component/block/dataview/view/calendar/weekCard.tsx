import React, { useRef } from 'react';
import { Cell, Icon, IconObject, ObjectName, DropTarget, SelectionTarget } from 'Component';
import * as I from 'Interface';
import { canWrite, weekRelations } from './week';
import { weekSelectionId } from '../board/drag';
import { useCardTitleTooltip } from '../cardTitleTooltip';

interface Props extends I.ViewComponent {
	record: any;
	subId: string;
	targetId: string;
	colorRelationKey: string;
	canDrag: boolean;
	grouped?: boolean;
	onRemoveFromRow?: (element: HTMLElement) => void;
	onWeekDragStart: (e: any, record: any, node: HTMLElement, selectedTargets: string[]) => void;
};

const COLORS = [ 'grey', 'yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'ice', 'teal', 'lime' ];

const WeekCard = (props: Props) => {
	const { record, subId, targetId, colorRelationKey, canDrag, readonly, getView, rootId, block, onRemoveFromRow, onContext, onWeekDragStart } = props;
	const view = getView();
	const nodeRef = useRef<HTMLDivElement>(null);
	const titleTooltip = useCardTitleTooltip('.weekCardName > .name');
	const pressOnRemove = useRef(false);
	const relations = weekRelations(props);
	const idPrefix = `week-${targetId}`;
	const selectionId = weekSelectionId(block.id, targetId, record.id);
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
		if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || keyboard.isSelectionClearDisabled) return;
		U.Object.openConfig(e, record);
	};
	const onDragStart = (e: React.DragEvent<HTMLDivElement>) => {
		titleTooltip.clear();
		if (!draggable || pressOnRemove.current || !nodeRef.current) {
			e.preventDefault();
			e.stopPropagation();
			return;
		};
		const selection = S.Common.getRef('selectionProvider');
		const instances: string[] = selection?.getRecordInstances?.() || [];
		const prefix = `week:${block.id}:`;
		const scope = nodeRef.current.closest('.viewContent.calendarWeek');
		const available = new Set(Array.from(scope?.querySelectorAll('.weekCard .selectionTarget') || [])
			.map(el => el.getAttribute('data-id')));
		const selected = instances.includes(selectionId)
			? instances.filter(id => id.startsWith(prefix) && available.has(id))
			: [ selectionId ];
		const selectedTargets = selected.map(id => id.slice(prefix.length, id.lastIndexOf(':')));
		selection?.cancelGesture?.();
		selection?.setRecordInstances(selected);
		onWeekDragStart(e, record, nodeRef.current, selectedTargets);
	};
	let content = (
		<div className={cn.join(' ')}>
			<div className="weekCardName">
			{onRemoveFromRow && <Icon name="common/close" size={14} className="removeFromRow" withBackground={true}
				tooltipParam={{ text: translate('blockDataviewCalendarRemoveFromRow') }}
				onMouseDown={e => e.stopPropagation()}
				onClick={e => { e.preventDefault(); e.stopPropagation(); onRemoveFromRow(e.currentTarget as HTMLElement); }} />}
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

	content = <SelectionTarget id={selectionId} type={I.SelectType.Record}>{content}</SelectionTarget>;

	return (
		<div ref={nodeRef} id={`record-${targetId}`} className="record weekCard" draggable={draggable}
			{...U.Common.dataProps({ id: record.id })}
			onClick={onOpen}
			onMouseMove={titleTooltip.onMouseMove}
			onMouseOut={titleTooltip.onMouseOut}
			onMouseDownCapture={e => {
				titleTooltip.clear();
				pressOnRemove.current = !!(e.target as HTMLElement).closest('.removeFromRow');
			}}
			onContextMenuCapture={e => onContext(e, record.id, subId, selectionId)}
			onDoubleClick={e => e.stopPropagation()}
			onDragStartCapture={onDragStart}>

			{canDrag ? <DropTarget rootId={rootId} id={targetId} dropType={I.DropType.Record} viewType={view.type}>{content}</DropTarget> : content}
		</div>
	);
};

export default WeekCard;
