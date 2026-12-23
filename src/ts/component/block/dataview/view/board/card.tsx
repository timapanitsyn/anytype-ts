import React, { forwardRef, useRef, useState, useEffect, useImperativeHandle, MouseEvent } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Cell, SelectionTarget, ObjectCover, Icon } from 'Component';
import * as I from 'Interface';
import { cardInstanceId, boardSelectionId } from './drag';
import { canWrite } from '../calendar/week';
import { isMultiValueBoardFormat } from 'Lib/boardGrouping';
import { useCardTitleTooltip } from '../cardTitleTooltip';
import { getCardColor } from 'Lib/cardColor';

interface Props extends I.ViewComponent {
	id: string;
	colorRelationKey?: string;
	groupId: string;
	onRemoveCard?: (groupId: string, record: any, element: HTMLElement) => void;
	onDragStartCard?: (e: any, groupId: any, record: any) => void;
};

const BoardCard = forwardRef<I.RowRef, Props>((props, ref) => {

	const {
		rootId, block, groupId, id, isPopup, isInline, getView, onContext, onRefCell, getIdPrefix, getVisibleRelations, getCoverObject, onEditModeClick, canCellEdit,
		onDragStartCard, onCellClick, onRemoveCard, readonly, getKeys, colorRelationKey,
	} = props;
	const nodeRef = useRef(null);
	const titleTooltip = useCardTitleTooltip('.cellContent.isName div.name');
	const [ isEditing, setIsEditing ] = useState(false);
	const { config } = S.Common;
	const view = getView();
	const { coverFit, hideIcon } = view;
	const relations = getVisibleRelations();
	const groupRelation = S.Record.getRelationByKey(view.groupRelationKey);
	const isMultiValueGroup = isMultiValueBoardFormat(groupRelation?.format);
	const instanceId = isMultiValueGroup ? cardInstanceId(groupId, id) : id;
	const selectionId = (isMultiValueGroup || isInline) ? boardSelectionId(block.id, groupId, id) : id;
	const idPrefix = isMultiValueGroup ? `${getIdPrefix()}:${groupId}` : getIdPrefix();
	const subId = Dataview.getBoardSubId(rootId, block.id, groupId, isMultiValueGroup);
	const record = S.Detail.get(subId, id, getKeys(view.id));
	const color = getCardColor(record, colorRelationKey);

	const cn = [ 'card', U.Data.layoutClass(record.id, record.layout) ];
	const { done } = record;
	const cover = getCoverObject(id);
	const relationName: any = S.Record.getRelationByKey('name') || {};
	const canEdit = canCellEdit(relationName, record);
	const canRemove = isMultiValueGroup && !Dataview.isEmptyGroup(groupId) && canWrite(readonly, groupRelation, record);

	if (coverFit) {
		cn.push('coverFit');
	};

	if (cover) {
		cn.push('withCover');
	};

	const onClick = (e: any) => {
		e.preventDefault();

		const selection = S.Common.getRef('selectionProvider');
		const subId = Dataview.getBoardSubId(rootId, block.id, groupId, isMultiValueGroup);
		const record = S.Detail.get(subId, id);
		const cb = {
			0: () => U.Object.openConfig(e, record),
			1: () => U.Object.openConfig(e, record),
			2: () => onContext(e, record.id, subId, selectionId)
		};

		const ids = (isMultiValueGroup ? selection?.getRecordInstances?.() : selection?.get(I.SelectType.Record)) || [];
		if (((e.ctrlKey || e.metaKey) && (ids.length > 1)) || keyboard.isSelectionClearDisabled) {
			return;
		};

		if (cb[e.button]) {
			cb[e.button]();
		};
	};

	const onCellClickHandler = (e: MouseEvent, vr: I.ViewRelation) => {
		const subId = Dataview.getBoardSubId(rootId, block.id, groupId, isMultiValueGroup);
		const record = S.Detail.get(subId, id);
		const relation = S.Record.getRelationByKey(vr.relationKey);

		if (!relation) {
			return;
		};

		e.preventDefault();
		e.stopPropagation();

		if (isMultiValueGroup && relation.relationKey == 'name') {
			onClick(e);
			return;
		};
		onCellClick?.(e, relation.relationKey, record.id, record, isMultiValueGroup ? groupId : undefined);
	};

	const onDragStartCardHandler = (e: any) => {
		if (keyboard.isFocused || isEditing) {
			e.preventDefault();
			return;
		};

		const subId = Dataview.getBoardSubId(rootId, block.id, groupId, isMultiValueGroup);
		const relations = getVisibleRelations();
		const record = S.Detail.get(subId, id, relations.map(it => it.relationKey));

		onDragStartCard?.(e, groupId, record);
	};

	const resize = () => {
		const node = nodeRef.current;
		if (!node) {
			return;
		};

		const cells = U.Dom.selectAll('.cellContent', node);
		const nonEmpty = U.Dom.selectAll('.cellContent:not(.isEmpty)', node);
		const last = nonEmpty.length ? nonEmpty[nonEmpty.length - 1] : null;

		cells.forEach(el => U.Dom.removeClass(el, 'last'));
		if (last) {
			U.Dom.addClass(last, 'last');
		};
	};

	let content = (
		<div className={color ? `cardContent cardColor-${color}` : 'cardContent'}>
			<ObjectCover object={cover} isPopup={isPopup} />

			<div className="inner">
				{canRemove ? (
					<Icon
						name="common/close"
						size={14}
						className="removeFromColumn"
						withBackground={true}
						tooltipParam={{ text: translate('blockDataviewBoardRemoveFromColumn') }}
						onMouseDown={e => e.stopPropagation()}
						onClick={e => {
							e.preventDefault();
							e.stopPropagation();
							onRemoveCard?.(groupId, record, e.currentTarget as HTMLElement);
						}}
					/>
				) : ''}
				{relations.map((relation: any, i: number) => {
					const id = Relation.cellId(idPrefix, relation.relationKey, record.id);
					const isName = relation.relationKey == 'name';
					const iconSize = relation.relationKey == 'name' ? 20 : 16;

					return (
						<Cell
							elementId={id}
							key={`board-cell-${view.id + relation.relationKey}`}
							{...props}
							getRecord={() => record}
							recordId={record.id}
							groupId={groupId}
							subId={subId}
							ref={ref => onRefCell(ref, Relation.cellId(idPrefix, relation.relationKey, record.id))}
							relationKey={relation.relationKey}
							viewType={view.type}
							idPrefix={idPrefix}
							arrayLimit={2}
							tooltipParam={isName ? {} : { text: relation.name, typeX: I.MenuDirection.Left }}
							onClick={e => onCellClickHandler(e, relation)}
							iconSize={iconSize}
							size={iconSize}
							withName={true}
							noInplace={!isName}
							editModeOn={isEditing}
						/>
					);
				})}
			</div>
		</div>
	);

	content = (
		<SelectionTarget id={selectionId} type={I.SelectType.Record}>
			{content}
		</SelectionTarget>
	);

	useEffect(() => {
		resize();
	}, [ relations.length ]);

	useImperativeHandle(ref, () => ({
		setIsEditing,
	}));

	return (
		<AnimatePresence mode="popLayout">
			<motion.div
				ref={nodeRef} 
				id={`record-${instanceId}`}
				className={cn.join(' ')} 
				draggable={!readonly}
				onMouseMove={titleTooltip.onMouseMove}
				onMouseOut={titleTooltip.onMouseOut}
				onMouseDownCapture={titleTooltip.clear}
				onDragStart={e => { titleTooltip.clear(); onDragStartCardHandler(e); }}
				onClick={e => onClick(e)}
				onContextMenuCapture={e => onContext(e, record.id, subId, selectionId)}
				{...U.Common.dataProps({ id: record.id })}
				{...U.Common.animationProps({
					transition: { duration: 0.2, delay: 0.1 },
				})}
			>
				{!isMultiValueGroup && canEdit && config.experimental ? (
					<Icon
						name="common/edit"
						className={[ 'edit', isEditing ? 'enabled' : '' ].join(' ')}
						onClick={e => onEditModeClick(e, record.id, isMultiValueGroup ? groupId : undefined)}
					/>
				) : ''}


				{content}
			</motion.div>
		</AnimatePresence>
	);

});

export default BoardCard;
