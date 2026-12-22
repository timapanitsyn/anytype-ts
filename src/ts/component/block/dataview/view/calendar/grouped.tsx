import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useState, useRef } from 'react';
import { Cell, DropTarget, Icon, IconObject, LoadMore, ObjectName } from 'Component';
import * as I from 'Interface';
import WeekCard from './weekCard';
import { LinkAction } from '../board/drag';
import { pendingWeekRecords, readWeekDrag, sameValues, sameWeekDrag, timestampDay, weekDragIdsMatch, weekDropDate, weekDropLinks, WeekTarget } from './weekDrag';
import { confirmRemoveGroupValue } from '../board/remove';
import { calendarDayFilters, calendarQueryOptions, canWrite, Day, dayKey, dropTimestamp, isNoDateDay, NO_DATE_DAY, parseWeekTarget, previewLimit, weekKeys, weekScope, weekTarget, WEEK_LIMIT, WEEK_MAX } from './week';

type CalendarDates = ReturnType<typeof U.Date.getCalendarMonth>;

interface Props extends I.ViewComponent {
	dates: CalendarDates;
	visibleDates?: CalendarDates;
	showNoDate?: boolean;
	noDateCollapsed?: boolean;
	onNoDateCount?: (count: number) => void;
	weekInstanceId?: string;
	groupRelationKey: string;
	colorRelationKey: string;
	onCreate: (details: any) => void;
};

interface Lane {
	value: string;
	days: Map<string, any[]>;
};

const LANE_LIMIT = 40;
const CELL_INCREMENT = 20;
let subscriptionSequence = 0;

const GroupedWeek = forwardRef<I.ViewRef, Props>((props, ref) => {
	const { dates, visibleDates = dates, groupRelationKey, colorRelationKey, rootId, block, readonly, getView, getTarget, getSearchIds, isCollection, isAllowedObject, onCreate } = props;
	const view = getView();
	const dateKey = view.groupRelationKey;
	const relation = S.Record.getRelationByKey(groupRelationKey);
	const dateRelation = S.Record.getRelationByKey(dateKey);
	const scope = weekScope(props, groupRelationKey, props.weekInstanceId);
	const keys = weekKeys(props, groupRelationKey, colorRelationKey);
	const canDrag = !readonly && dateRelation && !dateRelation.isReadonlyValue;
	const canGroup = !readonly && relation && !relation.isReadonlyValue;
	const showNoDate = !!props.showNoDate && !!dateRelation && !dateRelation.isReadonlyValue;
	const visibleDays = showNoDate ? [ { ...NO_DATE_DAY, isWeekend: false, isToday: false }, ...visibleDates ] : visibleDates;
	const first = dates[0];
	const last = dates[dates.length - 1];
	const target = getTarget();
	const searchIds = getSearchIds();
	const [ requestLimit, setRequestLimit ] = useState(WEEK_LIMIT);
	const [ undatedLimit, setUndatedLimit ] = useState(WEEK_LIMIT);
	const [ laneLimit, setLaneLimit ] = useState(LANE_LIMIT);
	const [ expanded, setExpanded ] = useState<Record<string, number>>({});
	const [ refresh, setRefresh ] = useState(0);
	const [ result, setResult ] = useState<{ id: string; ok: boolean; totalKnown: boolean }>(null);
	const [ undatedResult, setUndatedResult ] = useState<{ id: string; ok: boolean; totalKnown: boolean }>(null);
	const [, forceUpdate] = useState(0);
	const preview = previewLimit(props);
	const activeSubId = useRef('');
	const activeUndatedSubId = useRef('');
	const validDays = new Set(visibleDays.map(dayKey));
	const activeDays = showNoDate && props.noDateCollapsed ? new Set(visibleDates.map(dayKey)) : validDays;
	const activeDaysRef = useRef(activeDays);
	activeDaysRef.current = activeDays;
	const readonlyRef = useRef(readonly);
	readonlyRef.current = readonly;

	const baseFilters: I.Filter[] = [
		{ relationKey: 'resolvedLayout', condition: I.FilterCondition.NotIn, value: U.Object.excludeFromSet() },
		...Dataview.getActiveFilters(view),
	];
	if (searchIds) {
		baseFilters.push({ relationKey: 'id', condition: I.FilterCondition.In, value: searchIds });
	};
	const filters = dateRelation && first && last ? baseFilters.concat(calendarDayFilters(dateKey, dateRelation.format, first, last)) : baseFilters;
	const sorts = Dataview.getFilteredSorts(view.sorts);
	const query = {
		spaceId: S.Common.space,
		limit: requestLimit,
		...calendarQueryOptions(rootId, filters, sorts),
		keys,
		sources: target.setOf || [],
		collectionId: isCollection ? target.id : '',
	};
	const signature = JSON.stringify([ scope, query, refresh ]);
	// Use a fresh subscription identity for every changed query: a late response from a previous week cannot overwrite it.
	const subId = useMemo(() => [ props.getSubId(), 'calendarWeek', ++subscriptionSequence ].join('-'), [ signature ]);
	const undatedQuery = {
		...query,
		limit: undatedLimit,
		...calendarQueryOptions(rootId, dateRelation ? baseFilters.concat(calendarDayFilters(dateKey, dateRelation.format, NO_DATE_DAY)) : baseFilters, sorts),
	};
	const undatedSignature = JSON.stringify([ scope, undatedQuery, showNoDate, refresh ]);
	const undatedSubId = useMemo(() => [ props.getSubId(), 'calendarWeekNoDate', ++subscriptionSequence ].join('-'), [ undatedSignature ]);

	useEffect(() => {
		activeSubId.current = subId;
		if (!relation || !dateRelation || !first || !last) return;
		let active = true;
		U.Subscription.subscribe({ ...query, subId }, message => {
			if (active) {
				setResult({ id: subId, ok: !message.error?.code, totalKnown: !!message.counters });
			} else {
				U.Subscription.destroyList([ subId ], true);
			};
		});
		return () => {
			active = false;
			activeSubId.current = '';
			U.Subscription.destroyList([ subId ], true);
		};
	}, [ subId ]);
	useEffect(() => {
		if (!showNoDate || !relation || !dateRelation) return;
		activeUndatedSubId.current = undatedSubId;
		let active = true;
		U.Subscription.subscribe({ ...undatedQuery, subId: undatedSubId }, message => {
			if (active) {
				setUndatedResult({ id: undatedSubId, ok: !message.error?.code, totalKnown: !!message.counters });
			} else {
				U.Subscription.destroyList([ undatedSubId ], true);
			};
		});
		return () => {
			active = false;
			activeUndatedSubId.current = '';
			U.Subscription.destroyList([ undatedSubId ], true);
		};
	}, [ undatedSubId ]);

	useImperativeHandle(ref, () => ({ load: () => forceUpdate(v => v + 1) }));

	const records = S.Record.getRecords(subId, keys);
	const undatedRecords = showNoDate ? S.Record.getRecords(undatedSubId, keys) : [];
	const { total } = S.Record.getMeta(subId, '');
	const undatedTotal = showNoDate ? S.Record.getMeta(undatedSubId, '').total : 0;
	const ready = result?.id == subId && result.ok;
	const complete = ready && result.totalKnown && records.length >= total;
	const error = result?.id == subId && !result.ok;
	const undatedReady = showNoDate && undatedResult?.id == undatedSubId && undatedResult.ok;
	const undatedComplete = undatedReady && undatedResult.totalKnown && undatedRecords.length >= undatedTotal;
	const undatedError = showNoDate && undatedResult?.id == undatedSubId && !undatedResult.ok;
	const undatedCount = undatedReady ? (undatedResult.totalKnown ? undatedTotal : new Set(undatedRecords.map(it => it.id)).size) : 0;
	useEffect(() => props.onNoDateCount?.(undatedCount), [ props.onNoDateCount, undatedCount ]);
	useEffect(() => () => props.onNoDateCount?.(0), [ props.onNoDateCount ]);
	const groups = new Map<string, Lane>();
	const getLane = (value: string) => {
		if (!groups.has(value)) groups.set(value, { value, days: new Map() });
		return groups.get(value);
	};
	const getGroupObject = (value: string) => {
		if (relation?.format != I.RelationType.Object) return S.Record.getOption(value);
		const participant = value.startsWith('_participant_') && U.Space.getParticipant(value);
		if (participant) return participant;
		const object = S.Detail.get(subId, value);
		return object._empty_ && showNoDate ? S.Detail.get(undatedSubId, value) : object;
	};
	const isResolvedGroup = (value: string) => {
		const object = value && getGroupObject(value);
		return !value || (object && !object._empty_ && !object.isDeleted && !object.isArchived);
	};
	const addRecords = (items: any[], undated: boolean) => {
		for (const record of items) {
			const timestamp = record[dateKey];
			if (record._empty_ || (undated ? !!timestamp : !timestamp)) continue;
			const key = undated ? dayKey(NO_DATE_DAY) : U.Date.date('Y-n-j', timestamp);
			if (!validDays.has(key)) continue;
			const values = Relation.getArrayValue(record[groupRelationKey]);
			for (const value of (values.length ? values : [ '' ])) {
				const lane = getLane(value);
				if (!lane.days.has(key)) lane.days.set(key, []);
				lane.days.get(key).push(record);
			};
		};
	};
	addRecords(records, false);
	addRecords(undatedRecords, true);
	const groupsRef = useRef(groups);
	groupsRef.current = groups;
	// Lanes are derived only from records in this week's current result.
	// Keep actual unassigned records available even when other lanes are paginated.
	const lanes = Array.from(groups.values()).sort((a, b) => Number(!a.value) - Number(!b.value));
	const visibleLanes = lanes.slice(0, laneLimit);
	if (groups.has('') && !visibleLanes.some(it => !it.value)) {
		visibleLanes.push(groups.get(''));
	};
	// With no records, keep a plain date grid available for creating the first object.
	// It has no group heading, so it does not represent an empty Unassigned lane.
	const emptyWeek = ready && (!showNoDate || undatedReady) && !lanes.length && !readonly && isAllowedObject() &&
		dateRelation && visibleDays.some(day => !dateRelation.isReadonlyValue || day.isToday);
	if (emptyWeek) {
		visibleLanes.push({ value: '', days: new Map() });
	};

	const notify = (key: string) => Preview.toastShow({ text: translate(key) });
	const getDaySubId = (day: Day) => isNoDateDay(day) ? undatedSubId : subId;
	const isActiveDay = (day: Day, expectedSubId: string) => activeDaysRef.current.has(dayKey(day)) &&
		!!expectedSubId && (isNoDateDay(day) ? activeUndatedSubId.current : activeSubId.current) == expectedSubId;

	const write = (id: string, details: { key: string, value: any }[]) => {
		if (!details.length || pendingWeekRecords.has(id)) return;
		pendingWeekRecords.add(id);
		C.ObjectListSetDetails([ id ], details, message => {
			pendingWeekRecords.delete(id);
			if (message.error?.code) notify('blockDataviewBoardDropFailed');
		});
	};

	const onRemove = (element: HTMLElement, recordId: string, day: CalendarDates[number], lane: Lane) => {
		if (!relation || !lane.value) return;
		const recordSubId = getDaySubId(day);
		const object = getGroupObject(lane.value);
		const valueName = object && !object._empty_ ? (relation.format == I.RelationType.Object ? U.Object.name(object) : object.name) : '';
		const readValues = () => {
			const liveRelation = S.Record.getRelationByKey(groupRelationKey);
			if (!isActiveDay(day, recordSubId) || liveRelation?.format != relation.format || pendingWeekRecords.has(recordId) ||
				!S.Record.getRecordIds(recordSubId, '').includes(recordId)) return null;
			const current = S.Detail.get(recordSubId, recordId, keys);
			return canWrite(readonlyRef.current, liveRelation, current) && timestampDay(current[dateKey]) == dayKey(day)
				? Relation.getArrayValue(current[groupRelationKey]) : null;
		};
		confirmRemoveGroupValue(lane.value, valueName, relation.name || groupRelationKey, readValues,
			value => write(recordId, [ { key: groupRelationKey, value } ]), element);
	};

	const onDragStart = (e: any, record: any, node: HTMLElement, selectedTargets: string[], day: CalendarDates[number], lane: Lane) => {
		const grabbedId = weekTarget(scope, day, lane.value, record.id, getDaySubId(day));
		const grabbed = parseWeekTarget(scope, grabbedId);
		const selected = [ grabbedId, ...selectedTargets ];
		const viewId = view.id;
		const dateFormat = dateRelation?.format;
		const groupFormat = relation?.format;
		const read = (target: WeekTarget) => {
			const live = getView();
			const liveDateRelation = S.Record.getRelationByKey(dateKey);
			const liveRelation = S.Record.getRelationByKey(groupRelationKey);
			if (live?.id != viewId || live.groupRelationKey != dateKey || liveDateRelation?.format != dateFormat || liveRelation?.format != groupFormat ||
				!isActiveDay(target.day, target.subscriptionId) || pendingWeekRecords.has(target.record)) return null;
			const current = S.Detail.get(target.subscriptionId, target.record, keys);
			if (!canWrite(readonlyRef.current, liveDateRelation, current)) return null;
			const values = Relation.getArrayValue(current[groupRelationKey]);
			if (target.lane ? !values.includes(target.lane) : !!values.length) return null;
			return { date: current[dateKey], values };
		};
		const captured = readWeekDrag(scope, selected, read);
		if (!captured) {
			e.preventDefault();
			e.stopPropagation();
			notify('blockDataviewBoardDropConflict');
			return;
		};
		const targets = new Map(captured.map(it => [ it.id, it.targets[0] ]));
		S.Common.getRef('dragProvider')?.onDragStart(e, I.DropType.Record, captured.map(it => it.id), {
			getNode: () => node,
			getRecordNode: (id: string) => {
				const target = targets.get(id);
				return id == record.id ? node : target && U.Dom.get(`record-${weekTarget(scope, target.day, target.lane, id, target.subscriptionId)}`);
			},
			onRecordDrop: (targetId: string, ids: string[], position: I.BlockPosition) => {
				const destination = parseWeekTarget(scope, targetId);
				if (!destination || !weekDragIdsMatch(captured, ids)) return;
				const destinationSubId = destination.subscriptionId;
				const isActiveDestination = () => {
					if (!groupsRef.current.has(destination.lane) || !isActiveDay(destination.day, destinationSubId)) return false;
					if (!destination.record) return true;
					if (!S.Record.getRecordIds(destinationSubId, '').includes(destination.record)) return false;
					const anchor = S.Detail.get(destinationSubId, destination.record, [ dateKey, groupRelationKey ]);
					if (!anchor || anchor._empty_ || timestampDay(anchor[dateKey]) != dayKey(destination.day)) return false;
					const values = Relation.getArrayValue(anchor[groupRelationKey]);
					return destination.lane ? values.includes(destination.lane) : !values.length;
				};
				if (!isActiveDestination() || !sameWeekDrag(captured, readWeekDrag(scope, selected, read))) {
					notify('blockDataviewBoardDropConflict');
					return;
				};
				const plan = (action: LinkAction) => {
					if (!isActiveDestination() || !sameWeekDrag(captured, readWeekDrag(scope, selected, read))) return null;
					const liveRelation = S.Record.getRelationByKey(groupRelationKey);
					const maxCount = liveRelation.format == I.RelationType.Select ? 1 : liveRelation.maxCount;
					const updates: { id: string; details: { key: string; value: any }[] }[] = [];
					for (const it of captured) {
						const values = weekDropLinks(it, destination.lane, action, maxCount, grabbed);
						if (!values) return null;
						const details = [];
						if (!sameValues(it.values, values)) {
							const current = S.Detail.get(it.targets[0].subscriptionId, it.id, keys);
							if (!canWrite(readonlyRef.current, liveRelation, current) || !isResolvedGroup(destination.lane)) return null;
							details.push({ key: groupRelationKey, value: values });
						};
						const sameDay = timestampDay(it.date) == dayKey(destination.day);
						const singleTarget = captured.length == 1 && destination.record && destination.record != it.id && !isNoDateDay(destination.day) &&
							(!sameDay || grabbed.lane == destination.lane);
						const anchorDate = singleTarget ? S.Detail.get(destinationSubId, destination.record, [ dateKey ])[dateKey] : null;
						const value = singleTarget ? dropTimestamp(destination.day, anchorDate, position) : weekDropDate(it.date, destination.day);
						if (value !== it.date) details.push({ key: dateKey, value });
						if (details.length) updates.push({ id: it.id, details });
					};
					return updates;
				};
				const apply = (action: LinkAction) => {
					const updates = plan(action);
					if (!updates) {
						notify('blockDataviewBoardDropConflict');
						return;
					};
					updates.forEach(it => write(it.id, it.details));
				};
				const single = relation.format == I.RelationType.Select || relation.maxCount == 1;
				const choose = !single && !!destination.lane && captured.some(it => it.targets.some(target => target.lane && target.lane != destination.lane));
				if (!choose) {
					apply('move');
					return;
				};
				const anchor = destination.record ? U.Dom.get(`record-${targetId}`) : U.Dom.get(`week-cell-${weekTarget(scope, destination.day, destination.lane, '', destinationSubId)}`);
				if (!anchor) return;
				const options = [
					{ id: 'move', action: 'move', name: translate('blockDataviewBoardMoveHere'), iconParam: { name: 'menu/action/move' }, disabled: !plan('move') },
					{ id: 'addLink', action: 'add', name: translate('blockDataviewBoardAddHere'), iconParam: { name: 'plus/menu' }, disabled: !plan('add') },
				];
				S.Menu.open('select', {
					className: 'groupLinkActions',
					element: anchor,
					offsetY: position == I.BlockPosition.Top ? -anchor.offsetHeight : 0,
					data: {
						options,
						noVirtualisation: true,
						onSelect: (e: any, item: any) => apply(item.action as LinkAction),
					},
				});
			},
		});
	};

	const onAdd = (e: any, day: CalendarDates[number], lane: Lane) => {
		e?.stopPropagation();
		if (readonlyRef.current || !canCreate(day, lane)) return;
		const details: Record<string, number | string[] | null> = {};
		if (!dateRelation.isReadonlyValue) details[dateKey] = isNoDateDay(day) ? null : U.Date.timestamp(day.y, day.m, day.d, 12, 0, 0);
		if (canGroup) details[groupRelationKey] = lane.value ? [ lane.value ] : [];
		onCreate(details);
	};

	const canCreate = (day: CalendarDates[number], lane: Lane) => !readonly && activeDaysRef.current.has(dayKey(day)) && isAllowedObject() &&
		dateRelation && (!dateRelation.isReadonlyValue || day.isToday) && (canGroup || !lane.value) && isResolvedGroup(lane.value);

	const Label = ({ lane }: { lane: Lane }) => {
		const { value } = lane;
		if (!value) return <span className="laneText">{translate('commonUncategorized')}</span>;
		const resolved = getGroupObject(value);
		if (!resolved || resolved._empty_ || resolved.isDeleted || resolved.isArchived) {
			return <span className="laneText" title={value}>{translate('blockDataviewCalendarUnresolvedGroup')}</span>;
		};
		if (relation.format == I.RelationType.Object) {
			return <div className="laneObject" onClick={e => U.Object.openConfig(e, resolved)}><IconObject object={resolved} size={16} /><ObjectName object={resolved} /></div>;
		};
		const id = Relation.cellId(`${subId}-${value}`, groupRelationKey, value);
		return <Cell rootId={rootId} block={block} subId={subId} elementId={id} idPrefix={`${subId}-${value}`} relationKey={groupRelationKey}
			viewType={I.ViewType.Grid} getRecord={() => ({ id: value, [groupRelationKey]: [value] })} readonly={true} arrayLimit={1} withName={true} />;
	};

	return (
		<div className="weekGroups">
			{error && <div className="weekNotice">{translate('blockDataviewCalendarLoadError')} <button onClick={() => setRefresh(v => v + 1)}>{translate('blockDataviewCalendarLoadMore')}</button></div>}
			{ready && !complete && <div className="weekNotice">
				{U.String.sprintf(translate('blockDataviewCalendarPartialWeek'), records.length, result.totalKnown ? total : '?')}
				{requestLimit < WEEK_MAX && <button onClick={() => setRequestLimit(v => Math.min(v + WEEK_LIMIT, WEEK_MAX))}>{translate('blockDataviewCalendarLoadMore')}</button>}
			</div>}
			{undatedError && <div className="weekNotice">{translate('blockDataviewCalendarNoDate')}: {translate('blockDataviewCalendarLoadError')} <button onClick={() => setRefresh(v => v + 1)}>{translate('blockDataviewCalendarLoadMore')}</button></div>}
			{undatedReady && !undatedComplete && <div className="weekNotice">
				{translate('blockDataviewCalendarNoDate')}
				{undatedLimit < WEEK_MAX && <button onClick={() => setUndatedLimit(v => Math.min(v + WEEK_LIMIT, WEEK_MAX))}>{translate('blockDataviewCalendarLoadMore')}</button>}
			</div>}
			{visibleLanes.map(lane => (
				<section className="weekGroup" key={lane.value}>
					{!emptyWeek && <div className="laneHeader"><Label lane={lane} /></div>}
					<div className="laneDays">
						{visibleDays.map(day => {
							const key = dayKey(day);
							const daySubId = getDaySubId(day);
							const cellId = weekTarget(scope, day, lane.value, '', daySubId);
							const items = lane.days.get(key) || [];
							const limit = Math.max(preview, expanded[cellId] || 0);
							const cn = [ 'day', 'laneDay', isNoDateDay(day) ? 'noDate' : '', day.isWeekend ? 'weekend' : '', day.isToday ? 'active' : '' ];
							return <div key={key} id={`week-cell-${cellId}`} className={cn.join(' ')} onDoubleClick={e => onAdd(e, day, lane)}>
								{canCreate(day, lane) && <Icon name="plus/menu" className="plus laneAdd" withBackground={true} tooltipParam={{ text: translate('commonNewObject') }} onClick={e => onAdd(e, day, lane)} />}
								<div className="items">
									{items.slice(0, limit).map(record => <WeekCard {...props} key={record.id} record={record} subId={daySubId}
										targetId={weekTarget(scope, day, lane.value, record.id, daySubId)} colorRelationKey={colorRelationKey} canDrag={canDrag}
										grouped={true} onRemoveFromRow={lane.value && canWrite(readonly, relation, record) ? (element) => onRemove(element, record.id, day, lane) : undefined}
										onWeekDragStart={(e, record, node, selectedTargets) => onDragStart(e, record, node, selectedTargets, day, lane)} />)}
									{items.length > limit && <div className="weekLoadMore" onDoubleClick={e => e.stopPropagation()}>
										<LoadMore limit={CELL_INCREMENT} loaded={limit} total={items.length} onClick={e => {
											e.stopPropagation();
											setExpanded(prev => ({ ...prev, [cellId]: limit + CELL_INCREMENT }));
										}} />
									</div>}
									{!emptyWeek && canDrag && <DropTarget rootId={rootId} id={cellId} className="weekEmptyTarget" isTargetBottom={true} dropType={I.DropType.Record} viewType={view.type} />}
								</div>
							</div>;
						})}
					</div>
				</section>
			))}
			{lanes.some(lane => !visibleLanes.includes(lane)) && <div className="weekNotice"><button onClick={() => setLaneLimit(v => v + LANE_LIMIT)}>{translate('blockDataviewCalendarLoadMore')}</button></div>}
		</div>
	);
});

export default GroupedWeek;
