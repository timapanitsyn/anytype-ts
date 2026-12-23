import React, { forwardRef, useRef, useEffect, useLayoutEffect, useImperativeHandle, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Icon, LoadMore, Cell } from 'Component';
import Card from './card';
import { cardInstanceId } from './drag';
import { isMultiValueBoardFormat } from 'Lib/boardGrouping';
import { getCardColor } from 'Lib/cardColor';
import * as I from 'Interface';

interface Props extends I.ViewComponent {
	id: string;
	value: any;
	colorRelationKey?: string;
	recordIdx?: number;
	isHiddenEmpty?: () => boolean;
	onHiddenChange?: () => void;
	onDragStartColumn?: (e: any, groupId: string) => void;
	onRemoveCard?: (groupId: string, record: any, element: HTMLElement) => void;
	onDragStartCard?: (e: any, groupId: string, record: any) => void;
	getSubId?: () => string;
};

interface RefProps {
	getItems: () => any[];
	forceUpdate: () => void;
	isComplete: () => boolean;
};

// Column IDs are stable across reloads. Serialize each Object-column lifecycle
// so a late unsubscribe cannot remove a newly mounted subscription.
const columnOperations = new Map<string, Promise<void>>();
const enqueueColumnOperation = (subId: string, operation: () => Promise<void>) => {
	const next = (columnOperations.get(subId) || Promise.resolve()).then(operation);
	columnOperations.set(subId, next);
	next.finally(() => { if (columnOperations.get(subId) === next) columnOperations.delete(subId); });
};

const BoardColumn = forwardRef<RefProps, Props>((props, ref) => {

	const { 
		id, rootId, block, value, isCollection, isHiddenEmpty, getSubId, getView, getLimit, onDragStartColumn, getTarget, onRefRecord, applyObjectOrder,
		getSearchIds, getKeys, onRecordAdd, onHiddenChange, colorRelationKey,
	} = props;
	const view = getView();
	const { coverRelationKey, hideIcon } = view;
	const format = S.Record.getRelationByKey(view.groupRelationKey)?.format;
	const isObjectGroup = format == I.RelationType.Object;
	const isMultiValueGroup = isMultiValueBoardFormat(format);
	const target = getTarget();
	const subId = getSubId();
	const { total } = S.Record.getMeta(subId, '');
	const limit = getLimit();
	const head = {};
	const cn = [ 'column' ];
	const cnbg = [];
	const isAllowedObject = props.isAllowedObject();
	const details = isObjectGroup ? Dataview.getBoardGroupDetails(rootId, block.id, id, subId) : null;
	const detailsSubId = details?.subId || subId;
	const linked = isObjectGroup ? details?.object : isMultiValueGroup && !Dataview.isEmptyGroup(id) ? S.Record.getOption(id) : null;
	const unavailable = isMultiValueGroup && !Dataview.isEmptyGroup(id) && (!linked || linked.isDeleted || linked.isArchived);
	const tooltip = Dataview.getCreateTooltip(rootId, block.id, target.id, view.id);
	const nodeRef = useRef(null);
	const offset = useRef(0);
	const mounted = useRef(true);
	const loaded = useRef(false);
	const subscribedKeys = useRef<string[]>([]);

	const columnColor = view.groupBackgroundColors && !Dataview.isEmptyGroup(id) ? getCardColor({ [view.groupRelationKey]: value }, view.groupRelationKey) : '';
	if (columnColor) {
		cn.push('withColor');
		cnbg.push(`bgColor bgColor-${columnColor}`);
	};

	// "No value" stays mounted to keep its subscription, see Dataview.isGroupHiddenEmpty.
	// Read here, not in the board, so a flip re-renders this column only
	const isHidden = isHiddenEmpty ? isHiddenEmpty() : false;
	const wasHidden = useRef(isHidden);
	const [ , setDummy ] = useState(0);

	if (isHidden) {
		cn.push('dn');
	};

	head[view.groupRelationKey] = value;

	const load = (clear: boolean) => {
		if (!view) {
			return;
		};

		const relation = S.Record.getRelationByKey(view.groupRelationKey);
		if (!relation) {
			return;
		};

		const el = block.content.objectOrder.find(it => (it.viewId == view.id) && (it.groupId == id));
		const objectIds = Dataview.getBoardObjectOrder(rootId, block.id, view.id, id) ?? (el ? el.objectIds || [] : []);
		const subId = getSubId();
		const limit = getLimit() + offset.current;
		const filters: I.Filter[] = [
			{ relationKey: 'resolvedLayout', condition: I.FilterCondition.NotIn, value: U.Object.excludeFromSet() },
			Dataview.getGroupFilter(relation, value, isMultiValueGroup),
		].concat(Dataview.getActiveFilters(view) as any[]);
		const sorts: I.Sort[] = [].concat(Dataview.getFilteredSorts(view.sorts));
		const searchIds = getSearchIds();

		if (objectIds.length && (!isMultiValueGroup || !sorts.length)) {
			sorts.unshift({ relationKey: 'id', type: I.SortType.Custom, customOrder: objectIds });
		};

		if (searchIds) {
			filters.push({ relationKey: 'id', condition: I.FilterCondition.In, value: searchIds || [] });
		};

		if (clear) {
			S.Record.recordsSet(subId, '', []);
		};

		loaded.current = false;
		const keys = getKeys(view.id);
		subscribedKeys.current = keys;
		const subscribe = (done: () => void) => U.Subscription.destroyList([ subId ], false, () => {
			if (!mounted.current) { done(); return; };
			U.Subscription.subscribe({
				subId,
				filters: filters.map(it => Dataview.filterMapper(U.Common.objectCopy(it), { rootId })),
				sorts: sorts.map(it => Dataview.sortMapper(U.Common.objectCopy(it))),
				keys,
				sources: target.setOf || [],
				limit,
				collectionId: (isCollection ? target.id : ''),
			}, message => {
				loaded.current = !message?.error?.code && !!message?.counters;
				if (mounted.current) S.Record.recordsSet(subId, '', applyObjectOrder(id, [ ...S.Record.getRecordIds(subId, '') ]));
				done();
			});
		});
		enqueueColumnOperation(subId, () => new Promise(resolve => subscribe(resolve)));
	};

	const getItems = () => {
		return applyObjectOrder(id, [ ...S.Record.getRecordIds(getSubId(), '') ]).map(id => ({ id }));
	};

	const getCoverObject = (id: string) => {
		if (!view?.coverRelationKey) {
			return null;
		};

		const subId = getSubId();
		const record = S.Detail.get(subId, id, getKeys(view.id));

		return Dataview.getCoverObject(subId, record, view.coverRelationKey);
	};

	const onLoadMore = () => {
		offset.current += getLimit();
		load(false);
	};

	const onAdd = (e: any, dir: number) => {
		e.preventDefault();
		e.stopPropagation();

		onRecordAdd(e, dir, id);
	};

	const onMore = (e: any) => {
		e.preventDefault();
		e.stopPropagation();

		const node = nodeRef.current;
		const element = `#button-${U.Common.esc(id)}-more`;

		S.Menu.open('dataviewGroupEdit', {
			element,
			horizontal: I.MenuDirection.Center,
			offsetY: 4,
			onOpen: () => {
				U.Dom.addClass(U.Dom.select(element), 'active');
				U.Dom.addClass(node, 'active');
			},
			onClose: () => {
				U.Dom.removeClass(U.Dom.select(element), 'active');
				U.Dom.removeClass(node, 'active');
			},
			data: {
				rootId,
				blockId: block.id,
				groupId: id,
				getView,
			}
		});
	};

	const items = getItems();

	// Each multi-value card observes its own relation. Membership is provided
	// by the column subscription, so observing all cards here would re-render
	// the entire column when any individual relation value changes.
	if (!isMultiValueGroup) {
		items.forEach((item: any) => {
			S.Detail.get(subId, item.id, [ view.groupRelationKey ]);
		});
	};

	useEffect(() => {
		mounted.current = true;
		load(true);
		return () => {
			mounted.current = false;
			enqueueColumnOperation(subId, () => new Promise(resolve => U.Subscription.destroyList([ subId ], true, resolve)));
		};
	}, []);

	// The selected property may be absent from the view's visible relations.
	// Keep the window and order while updating the requested detail keys.
	useEffect(() => {
		const keys = getKeys(view.id);
		if (keys.length != subscribedKeys.current.length || keys.some(key => !subscribedKeys.current.includes(key))) {
			load(false);
		};
	}, [ colorRelationKey ]);

	// Only "No value" flips, and the board sizes itself after it renders: tell it about changes, not mounts.
	// A layout effect, so the board is sized before a drag measures the columns
	useLayoutEffect(() => {
		if (wasHidden.current != isHidden) {
			wasHidden.current = isHidden;
			onHiddenChange?.();
		};
	}, [ isHidden ]);

	useImperativeHandle(ref, () => ({
		getItems,
		isComplete: () => loaded.current && getItems().length === S.Record.getMeta(getSubId(), '').total,
		forceUpdate: () => setDummy(v => v + 1),
	}));

	return (
		<div 
			ref={nodeRef} 
			id={`column-${id}`} 
			className={cn.join(' ')}
			{...U.Common.dataProps({ id })}
		>
			<AnimatePresence mode="popLayout">
				<motion.div
					id={`column-${id}-head`} 
					className="head"
					{...U.Common.animationProps({
						transition: { duration: 0.2, delay: 0.1 },
					})}
				>
					<div className="sides">
						<div 
							className="side left"
							draggable={true}
							onDragStart={e => onDragStartColumn(e, id)}
							onClick={onMore}
						>
							{unavailable ? <span title={id}>{translate('blockDataviewCalendarUnresolvedGroup')}</span> : <Cell
								id={`board-head-${id}`} 
								rootId={rootId}
								subId={detailsSubId}
								block={block}
								relationKey={view.groupRelationKey} 
								viewType={I.ViewType.Grid}
								getRecord={() => head}
								readonly={true} 
								arrayLimit={4}
								withName={true}
								placeholder={translate('commonUncategorized')}
							/>}
						</div>

						<div className="side right">
							<Icon id={`button-${id}-more`} name="common/more" className="more" withBackground={true} tooltipParam={{ text: translate('blockDataviewBoardColumnSettings') }} onClick={onMore} />
							{isAllowedObject ? <Icon name="plus/menu" className="add" withBackground={true} tooltipParam={{ text: tooltip }} onClick={e => onAdd(e, -1)} /> : ''}
						</div>
					</div>

					<div className={cnbg.join(' ')} />
				</motion.div>
			</AnimatePresence>

			<div className="body">
				<div className="bg">
					{items.map((item: any, i: number) => (
						<Card
							ref={ref => onRefRecord(ref, isMultiValueGroup ? cardInstanceId(id, item.id) : item.id)}
							key={[ 'board', view.id, id, item.id ].join('-')}
							{...props}
							id={item.id}
							groupId={id}
							getRecord={() => item}
							getCoverObject={getCoverObject}
							recordIdx={i}
						/>
					))}

					{limit + offset.current < total ? (
						<LoadMore limit={limit} loaded={items.length} total={total} onClick={onLoadMore} />
					): ''}

					{isAllowedObject ? (
						<div id={`record-${id}-add`} className="card add" onClick={e => onAdd(e, 1)}>
							<Icon name="plus/menu" className="plus" />
						</div>
					) : ''}

					<div className={cnbg.join(' ')} />
				</div>
			</div>
		</div>
	);

});

export default BoardColumn;
