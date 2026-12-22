import React, { forwardRef, useRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { IconObject, ObjectName, Icon, DropTarget, LoadMore } from 'Component';
import * as I from 'Interface';
import WeekCard from './weekCard';
import { calendarQueryOptions, canWrite, dayKey, dropTimestamp, parseWeekTarget, previewLimit, weekKeys, weekScope, weekTarget, monthTarget, parseMonthTarget } from './week';

interface Props extends I.ViewComponent {
	d: number;
	m: number;
	y: number;
	isToday: boolean;
	week: boolean;
	weekInstanceId?: string;
	colorRelationKey: string;
	onCreate: (details: any) => void;
};

interface Ref {
	load: () => void;
};

const LIMIT = 4;
const WEEK_INCREMENT = 20;
let subscriptionSequence = 0;

const CalendarItem = forwardRef<Ref, Props>((props, ref) => {

	const { 
		rootId, block, className, d, m, y, isToday, isCollection, readonly, getSubId, getView, onContext, getKeys, getTarget, getSearchIds, isAllowedObject, week, colorRelationKey,
	} = props;
	const view = getView();
	const { hideIcon } = view;
	const keys = week ? weekKeys(props, colorRelationKey) : getKeys(view.id);
	const preview = week ? previewLimit(props) : LIMIT;
	const scope = weekScope(props, '', props.weekInstanceId);
	const day = { y, m, d };
	const [, forceUpdate] = useState(0);
	const baseQuery = week ? getQuery(preview) : null;
	const expansionKey = JSON.stringify([ scope, baseQuery ]);
	const [ expansion, setExpansion ] = useState({ key: '', limit: 0 });
	const limit = expansion.key == expansionKey && week ? Math.max(preview, expansion.limit) : preview;
	const weekQuery = baseQuery ? { ...baseQuery, limit } : null;
	const signature = JSON.stringify([ scope, weekQuery ]);
	const weekSubId = useMemo(() => [ getSubId(), view.id, 'week', y, m, d, ++subscriptionSequence ].join('-'), [ signature ]);
	const subId = week ? weekSubId : [ getSubId(), y, m, d ].join('-');
	const items = S.Record.getRecords(subId, keys);
	const { total } = S.Record.getMeta(subId, '');
	const cn = [ 'day' ];
	const relation = S.Record.getRelationByKey(view.groupRelationKey);
	const canDrag = relation && !relation.isReadonlyValue && !readonly;
	const nodeRef = useRef(null);

	if (className) {
		cn.push(className);
	};

	const load = () => {
		if (week) forceUpdate(v => v + 1);
		else loadData(subId, limit);
	};

	function getQuery (limit: number) {
		const view = getView();

		if (!view) {
			return;
		};
	
		const relation = S.Record.getRelationByKey(view.groupRelationKey);
		if (!relation) {
			return;
		};
	
		const object = getTarget();
		const start = U.Date.timestamp(y, m, d, 0, 0, 0);
		const end = U.Date.timestamp(y, m, d, 23, 59, 59);
		const filters: I.Filter[] = [
			{ relationKey: 'resolvedLayout', condition: I.FilterCondition.NotIn, value: U.Object.excludeFromSet() },
		].concat(Dataview.getActiveFilters(view) as any[]);
		const sorts: I.Sort[] = [].concat(Dataview.getFilteredSorts(view.sorts));
		const searchIds = getSearchIds();

		filters.push({ 
			relationKey: relation.relationKey, 
			condition: I.FilterCondition.GreaterOrEqual, 
			value: start, 
			quickOption: I.FilterQuickOption.ExactDate,
			format: relation.format,
		});

		filters.push({ 
			relationKey: relation.relationKey, 
			condition: I.FilterCondition.LessOrEqual, 
			value: end, 
			quickOption: I.FilterQuickOption.ExactDate,
			format: relation.format,
		});

		if (searchIds) {
			filters.push({ relationKey: 'id', condition: I.FilterCondition.In, value: searchIds || [] });
		};

		return {
			spaceId: S.Common.space,
			limit,
			...calendarQueryOptions(rootId, filters, sorts),
			keys: week ? weekKeys(props, colorRelationKey) : getKeys(view.id),
			sources: object.setOf || [],
			collectionId: (isCollection ? object.id : ''),
		};
	};

	const loadData = (subId: string, limit: number, onLoad?: (message: any) => void) => {
		const query = getQuery(limit);
		if (query) U.Subscription.subscribe({ ...query, subId }, onLoad);
	};

	const onOpen = (e: any, record: any) => {
		U.Object.openConfig(e, record);
	};

	const onMouseEnter = (e: any, item: any) => {
		const node = nodeRef.current;
		const element = U.Dom.select(`#record-${U.Common.esc(item.id)}`, node);
		const name = U.String.shorten(item.name, 50);

		if (element) {
			Preview.tooltipShow({ text: name, element });
		};
	};

	const onMouseLeave = () => {
		Preview.tooltipHide(false);
	};

	const onMore = (e: React.MouseEvent) => {
		if (week) {
			e.stopPropagation();
			setExpansion({ key: expansionKey, limit: Math.min(total, limit + WEEK_INCREMENT) });
			return;
		};

		const node = nodeRef.current;
		const view = getView();

		S.Menu.closeAll([ 'calendarDay' ], () => {
			S.Menu.open('calendarDay', {
				element: node,
				horizontal: I.MenuDirection.Center,
				width: (node?.offsetWidth || 0) + 8,
				offsetY: -((node?.offsetHeight || 0) + 4),
				classNameWrap: 'fromBlock',
				noFlipX: true,
				data: {
					...props,
					subId: getSubId(),
					load: loadData,
					blockId: block.id,
					relationKey: view.groupRelationKey,
					hideIcon: view.hideIcon,
					readonly,
					onCreate: onCreate,
				}
			});
		});
	};

	const onContextHandler = () => {
		const node = nodeRef.current;
		const options = [
			{ id: 'open', iconParam: { name: 'common/expand' }, name: translate('commonOpenObject') }
		] as I.Option[];

		if (canCreateValue) {
			options.push({ id: 'add', name: translate('commonNewObject') });
		};

		S.Menu.open('select', {
			element: node,
			offsetY: -(node?.offsetHeight || 0) + 32,
			offsetX: 16,
			noFlipX: true,
			noFlipY: true,
			data: {
				options,
				noVirtualisation: true,
				onSelect: (e: any, item: any) => {
					switch (item.id) {
						case 'open': onOpenDate(); break;
						case 'add': onCreate(e); break;
					};
				},
			}
		});
	};

	const onCreate = (e: any) => {
		if (!canCreateValue) {
			return;
		};

		e?.stopPropagation();

		const { d, m, y, getView, onCreate } = props;
		const view = getView();
		const details = {};

		if (!S.Record.getRelationByKey(view.groupRelationKey)?.isReadonlyValue) {
			details[view.groupRelationKey] = U.Date.timestamp(y, m, d, 12, 0, 0);
		};
		onCreate(details);
	};

	const onOpenDate = () => {
		const { d, m, y, getView } = props;
		const view = getView();

		U.Object.openDateByTimestamp(view.groupRelationKey, U.Date.timestamp(y, m, d, 12, 0, 0), 'config');
	};

	const canCreate = (): boolean => {
		if (!view) {
			return false;
		};

		const groupRelation = S.Record.getRelationByKey(view.groupRelationKey);
		return groupRelation && (!groupRelation.isReadonlyValue || isToday) && !readonly && isAllowedObject();
	};

	const onDragStart = (e: any, item: any) => {
		if (!canWrite(readonly, relation, item)) {
			e.preventDefault();
			return;
		};
		const node = e.currentTarget;
		S.Common.getRef('dragProvider')?.onDragStart(e, I.DropType.Record, [ item.id ], {
			getNode: () => node,
			onRecordDrop,
		});
	};

	const onRecordDrop = (targetId: string, ids: string[], position: I.BlockPosition) => {
		const dateRelation = view ? S.Record.getRelationByKey(view.groupRelationKey) : null;
		if (readonly || !dateRelation || dateRelation.isReadonlyValue) {
			return;
		};

		const target = parseMonthTarget(scope, targetId);
		if (!target || !target.subscriptionId || ids.includes(target.record)) {
			return;
		};
		const destination = target.record ? S.Detail.get(target.subscriptionId, target.record, [ view.groupRelationKey ]) : null;
		if (destination?._empty_) {
			return;
		};
		const writableIds = ids.filter(id => canWrite(readonly, dateRelation, S.Detail.get(subId, id, keys)));
		if (writableIds.length) {
			const value = dropTimestamp(target.day, destination?.[view.groupRelationKey], position);
			C.ObjectListSetDetails(writableIds, [ { key: view.groupRelationKey, value } ]);
		};
	};

	const onWeekDragStart = (e: any, record: any, node: HTMLElement) => {
		S.Common.getRef('dragProvider')?.onDragStart(e, I.DropType.Record, [ record.id ], {
			getNode: () => node,
			onRecordDrop: (targetId: string, ids: string[], position: I.BlockPosition) => {
				const target = parseWeekTarget(scope, targetId);
				const relation = S.Record.getRelationByKey(view.groupRelationKey);
				const current = S.Detail.get(subId, record.id, keys);
				if (!target || target.lane || !ids.includes(record.id) || !canWrite(readonly, relation, current) || target.record == current.id) return;

				if (!target.subscriptionId) return;
				const destination = target.record ? S.Detail.get(target.subscriptionId, target.record, [ view.groupRelationKey ]) : null;
				if (destination?._empty_) return;
				if (!destination && dayKey(target.day) == dayKey(day)) return;
				const value = dropTimestamp(target.day, destination?.[view.groupRelationKey], position);
				C.ObjectListSetDetails([ current.id ], [ { key: view.groupRelationKey, value } ]);
			},
		});
	};

	const canCreateValue = canCreate();

	let more = null;
	if (total > limit) {
		more = week ? (
			<div className="weekLoadMore" onDoubleClick={e => e.stopPropagation()}>
				<LoadMore limit={WEEK_INCREMENT} loaded={Math.min(items.length, limit)} total={total} onClick={onMore} />
			</div>
		) : (
			<div className="record more" onClick={onMore}>{U.String.sprintf(translate('commonCountMore'), total - limit, translate('commonMore'), U.Common.plural(total - limit, translate('pluralObject')).toLowerCase())}</div>
		);
	};

	const Item = (item: any) => {
		const canEdit = !item.isReadonly && S.Block.isAllowed(item.restrictions, [ I.RestrictionObject.Details ]) && U.Object.isTaskLayout(item.layout);
		const icon = hideIcon ? null : <IconObject id={`item-${item.id}-icon`} object={item} size={16} canEdit={canEdit} />;

		let content = (
			<>
				{icon}
				<ObjectName object={item} onClick={(e) => onOpen(e, item)} />
			</>
		);

		if (canDrag) {
			content = (
				<DropTarget {...props} rootId={rootId} id={monthTarget(scope, day, item.id, subId)} dropType={I.DropType.Record} viewType={view.type}>
					{content}
				</DropTarget>
			);
		};

		return (
			
			<div 
				id={`record-${item.id}`}
				className="record" 
				draggable={canWrite(readonly, relation, item)}
				data-id={item.id}
				onContextMenu={e => onContext(e, item.id)}
				onMouseEnter={e => onMouseEnter(e, item)}
				onMouseLeave={onMouseLeave}
				onDragStart={e => onDragStart(e, item)}
			>
				{content}
			</div>
		);
	};

	useEffect(() => {
		if (week) {
			if (!weekQuery) return;
			let active = true;
			U.Subscription.subscribe({ ...weekQuery, subId }, () => {
				if (!active) U.Subscription.destroyList([ subId ], true);
			});
			return () => {
				active = false;
				U.Subscription.destroyList([ subId ], true);
			};
		};
		loadData(subId, limit);
		return () => U.Subscription.destroyList([ subId ]);
	}, [ subId ]);

	useImperativeHandle(ref, () => ({
		load,
	}));

	return (
		<div 
			ref={nodeRef}
			className={cn.join(' ')}
			onContextMenu={onContextHandler}
			onDoubleClick={onCreate}
		>
			<div className="head">
				{canCreateValue ? (
					<Icon
						name="plus/menu" className="plus" withBackground={true}
						tooltipParam={{ text: translate(`commonNewObject`) }} 
						onClick={onCreate} 
					/> 
				) : ''}

				<div className="number" onClick={onOpenDate}>
					<div className="inner">{d}</div>
				</div>
			</div>

			<div className="items">
				{(week ? items.slice(0, limit) : items).map(item => week ? (
					<WeekCard key={item.id} {...props} record={item} subId={subId} targetId={weekTarget(scope, day, '', item.id, subId)}
						colorRelationKey={colorRelationKey} canDrag={canDrag} onWeekDragStart={onWeekDragStart} />
				) : <Item key={[ y, m, d, item.id ].join('-')} {...item} />)}

				{more}

				{canDrag && (week ? (
					<DropTarget rootId={rootId} id={weekTarget(scope, day, '', '', subId)} className="weekEmptyTarget" isTargetBottom={true} dropType={I.DropType.Record} viewType={view.type} />
				) : (
					<DropTarget rootId={rootId} id={monthTarget(scope, day, '', subId)} isTargetBottom={true} dropType={I.DropType.Record} viewType={view.type} />
				))}
			</div>
		</div>
	);

});

export default CalendarItem;
