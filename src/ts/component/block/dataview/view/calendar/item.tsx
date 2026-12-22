import React, { forwardRef, useRef, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useState } from 'react';
import { IconObject, ObjectName, Icon, DropTarget, LoadMore } from 'Component';
import * as I from 'Interface';
import WeekCard from './weekCard';
import { pendingWeekRecords, readWeekDrag, sameWeekDrag, timestampDay, weekDragIdsMatch, weekDropDate, WeekTarget } from './weekDrag';
import { calendarDayFilters, calendarQueryOptions, canWrite, dayKey, dropTimestamp, isActiveWeekDay, isNoDateDay, parseWeekTarget, previewLimit, registerWeekDay, weekKeys, weekScope, weekTarget, monthTarget, parseMonthTarget } from './week';

interface Props extends I.ViewComponent {
	d: number;
	m: number;
	y: number;
	isToday: boolean;
	week: boolean;
	weekInstanceId?: string;
	colorRelationKey: string;
	noDateCollapsed?: boolean;
	onNoDateCount?: (count: number) => void;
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
	const noDate = week && isNoDateDay(day);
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
	const weekState = useRef({ subId, readonly, noDateCollapsed: props.noDateCollapsed });
	weekState.current = { subId, readonly, noDateCollapsed: props.noDateCollapsed };

	if (className) {
		cn.push(className);
	};
	if (noDate && !cn.includes('noDate')) cn.push('noDate');

	useEffect(() => {
		if (noDate) props.onNoDateCount?.(total);
	}, [ noDate, total, props.onNoDateCount ]);
	useLayoutEffect(() => {
		if (!week || !weekQuery || (noDate && props.noDateCollapsed)) return;
		return registerWeekDay(scope, day, subId);
	}, [ subId, noDate && props.noDateCollapsed ]);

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
		const filters: I.Filter[] = [
			{ relationKey: 'resolvedLayout', condition: I.FilterCondition.NotIn, value: U.Object.excludeFromSet() },
		].concat(Dataview.getActiveFilters(view) as any[]);
		const sorts: I.Sort[] = [].concat(Dataview.getFilteredSorts(view.sorts));
		const searchIds = getSearchIds();

		filters.push(...calendarDayFilters(relation.relationKey, relation.format, day));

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
		if (noDate) options.length = 0;

		if (canCreateValue) {
			options.push({ id: 'add', name: translate('commonNewObject') });
		};
		if (!options.length) return;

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
		const currentView = getView();
		const dateRelation = S.Record.getRelationByKey(currentView?.groupRelationKey);
		if (noDate && (currentView?.id != view.id || currentView.groupRelationKey != view.groupRelationKey || weekState.current.subId != subId || weekState.current.noDateCollapsed ||
			weekState.current.readonly || !isActiveWeekDay(scope, day, subId) || !dateRelation || dateRelation.isReadonlyValue || !isAllowedObject())) return;
		const details = {};

		if (!dateRelation?.isReadonlyValue) {
			details[currentView.groupRelationKey] = noDate ? null : U.Date.timestamp(y, m, d, 12, 0, 0);
		};
		onCreate(details);
	};

	const onOpenDate = () => {
		if (noDate) return;
		const { d, m, y, getView } = props;
		const view = getView();

		U.Object.openDateByTimestamp(view.groupRelationKey, U.Date.timestamp(y, m, d, 12, 0, 0), 'config');
	};

	const canCreate = (): boolean => {
		if (!view || (noDate && props.noDateCollapsed)) {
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

	const onWeekDragStart = (e: any, record: any, node: HTMLElement, selectedTargets: string[]) => {
		const dateKey = view.groupRelationKey;
		const grabbed = weekTarget(scope, day, '', record.id, subId);
		const viewId = view.id;
		const dateFormat = relation?.format;
		const read = (target: WeekTarget) => {
			const live = getView();
			const liveRelation = S.Record.getRelationByKey(dateKey);
			if (target.lane || live?.id != viewId || live.groupRelationKey != dateKey || weekState.current.subId != subId ||
				liveRelation?.format != dateFormat || pendingWeekRecords.has(target.record) ||
				!isActiveWeekDay(scope, target.day, target.subscriptionId)) return null;
			const current = S.Detail.get(target.subscriptionId, target.record, keys);
			return canWrite(weekState.current.readonly, liveRelation, current) ? { date: current[dateKey], values: [] } : null;
		};
		const selected = [ grabbed, ...selectedTargets ];
		const records = readWeekDrag(scope, selected, read);
		if (!records) {
			e.preventDefault();
			e.stopPropagation();
			Preview.toastShow({ text: translate('blockDataviewBoardDropConflict') });
			return;
		};
		const targets = new Map(records.map(it => [ it.id, it.targets[0] ]));
		S.Common.getRef('dragProvider')?.onDragStart(e, I.DropType.Record, records.map(it => it.id), {
			getNode: () => node,
			getRecordNode: (id: string) => {
				const target = targets.get(id);
				return id == record.id ? node : target && U.Dom.get(`record-${weekTarget(scope, target.day, target.lane, id, target.subscriptionId)}`);
			},
			onRecordDrop: (targetId: string, ids: string[], position: I.BlockPosition) => {
				const target = parseWeekTarget(scope, targetId);
				if (!target || target.lane || !weekDragIdsMatch(records, ids) || !isActiveWeekDay(scope, target.day, target.subscriptionId)) return;
				if (!sameWeekDrag(records, readWeekDrag(scope, selected, read))) {
					Preview.toastShow({ text: translate('blockDataviewBoardDropConflict') });
					return;
				};
				const destination = target.record ? S.Detail.get(target.subscriptionId, target.record, [ dateKey ]) : null;
				if (target.record && (!S.Record.getRecordIds(target.subscriptionId, '').includes(target.record) || !destination || destination._empty_ ||
					timestampDay(destination?.[dateKey]) != dayKey(target.day))) return;
				const updates = records.flatMap(it => {
					const value = records.length == 1 && destination && target.record != it.id && !isNoDateDay(target.day)
						? dropTimestamp(target.day, destination[dateKey], position) : weekDropDate(it.date, target.day);
					return value === it.date ? [] : [ { id: it.id, value } ];
				});
				updates.forEach(it => pendingWeekRecords.add(it.id));
				updates.forEach(({ id, value }) => {
					C.ObjectListSetDetails([ id ], [ { key: dateKey, value } ], message => {
						pendingWeekRecords.delete(id);
						if (message.error?.code) Preview.toastShow({ text: translate('blockDataviewBoardDropFailed') });
					});
				});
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

				{!noDate && <div className="number" onClick={onOpenDate}>
					<div className="inner">{d}</div>
				</div>}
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
