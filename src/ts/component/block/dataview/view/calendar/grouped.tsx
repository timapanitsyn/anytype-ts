import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useState, useRef } from 'react';
import { Cell, DropTarget, Icon, IconObject, LoadMore, ObjectName } from 'Component';
import * as I from 'Interface';
import WeekCard from './weekCard';
import { changeLinks, LinkAction } from '../board/drag';
import { confirmRemoveGroupValue } from '../board/remove';
import { calendarQueryOptions, canWrite, dayKey, dropTimestamp, parseWeekTarget, previewLimit, weekKeys, weekScope, weekTarget, WEEK_LIMIT, WEEK_MAX } from './week';

type CalendarDates = ReturnType<typeof U.Date.getCalendarMonth>;

interface Props extends I.ViewComponent {
	dates: CalendarDates;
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
	const { dates, groupRelationKey, colorRelationKey, rootId, block, readonly, getView, getTarget, getSearchIds, isCollection, isAllowedObject, onCreate } = props;
	const view = getView();
	const dateKey = view.groupRelationKey;
	const relation = S.Record.getRelationByKey(groupRelationKey);
	const dateRelation = S.Record.getRelationByKey(dateKey);
	const scope = weekScope(props, groupRelationKey, props.weekInstanceId);
	const keys = weekKeys(props, groupRelationKey, colorRelationKey);
	const canDrag = !readonly && dateRelation && !dateRelation.isReadonlyValue;
	const canGroup = !readonly && relation && !relation.isReadonlyValue;
	const first = dates[0];
	const last = dates[dates.length - 1];
	const target = getTarget();
	const searchIds = getSearchIds();
	const [ requestLimit, setRequestLimit ] = useState(WEEK_LIMIT);
	const [ laneLimit, setLaneLimit ] = useState(LANE_LIMIT);
	const [ expanded, setExpanded ] = useState<Record<string, number>>({});
	const [ refresh, setRefresh ] = useState(0);
	const [ result, setResult ] = useState<{ id: string; ok: boolean; totalKnown: boolean }>(null);
	const [, forceUpdate] = useState(0);
	const preview = previewLimit(props);
	const pending = useRef(new Set<string>());
	const activeSubId = useRef('');
	const readonlyRef = useRef(readonly);
	readonlyRef.current = readonly;

	const filters: I.Filter[] = [
		{ relationKey: 'resolvedLayout', condition: I.FilterCondition.NotIn, value: U.Object.excludeFromSet() },
		...Dataview.getActiveFilters(view),
	];
	if (dateRelation && first && last) {
		filters.push({ relationKey: dateKey, condition: I.FilterCondition.GreaterOrEqual, value: U.Date.timestamp(first.y, first.m, first.d, 0, 0, 0), quickOption: I.FilterQuickOption.ExactDate, format: dateRelation.format });
		filters.push({ relationKey: dateKey, condition: I.FilterCondition.LessOrEqual, value: U.Date.timestamp(last.y, last.m, last.d, 23, 59, 59), quickOption: I.FilterQuickOption.ExactDate, format: dateRelation.format });
	};
	if (searchIds) {
		filters.push({ relationKey: 'id', condition: I.FilterCondition.In, value: searchIds });
	};
	const query = {
		spaceId: S.Common.space,
		limit: requestLimit,
		...calendarQueryOptions(rootId, filters, Dataview.getFilteredSorts(view.sorts)),
		keys,
		sources: target.setOf || [],
		collectionId: isCollection ? target.id : '',
	};
	const signature = JSON.stringify([ scope, query, refresh ]);
	// Use a fresh subscription identity for every changed query: a late response from a previous week cannot overwrite it.
	const subId = useMemo(() => [ props.getSubId(), 'calendarWeek', ++subscriptionSequence ].join('-'), [ signature ]);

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

	useImperativeHandle(ref, () => ({ load: () => forceUpdate(v => v + 1) }));

	const records = S.Record.getRecords(subId, keys);
	const { total } = S.Record.getMeta(subId, '');
	const ready = result?.id == subId && result.ok;
	const complete = ready && result.totalKnown && records.length >= total;
	const error = result?.id == subId && !result.ok;
	const validDays = new Set(dates.map(dayKey));
	const groups = new Map<string, Lane>();
	const getLane = (value: string) => {
		if (!groups.has(value)) groups.set(value, { value, days: new Map() });
		return groups.get(value);
	};
	const getGroupObject = (value: string) => relation?.format == I.RelationType.Object ?
		((value.startsWith('_participant_') && U.Space.getParticipant(value)) || S.Detail.get(subId, value)) : S.Record.getOption(value);
	const isResolvedGroup = (value: string) => {
		const object = value && getGroupObject(value);
		return !value || (object && !object._empty_ && !object.isDeleted && !object.isArchived);
	};
	for (const record of records) {
		const timestamp = record[dateKey];
		if (!timestamp) continue;
		const key = U.Date.date('Y-n-j', timestamp);
		if (!validDays.has(key)) continue;
		const values = Relation.getArrayValue(record[groupRelationKey]);
		for (const value of (values.length ? values : [ '' ])) {
			const lane = getLane(value);
			if (!lane.days.has(key)) lane.days.set(key, []);
			lane.days.get(key).push(record);
		};
	};
	// Lanes are derived only from records in this week's current result.
	// Keep actual unassigned records available even when other lanes are paginated.
	const lanes = Array.from(groups.values()).sort((a, b) => Number(!a.value) - Number(!b.value));
	const visibleLanes = lanes.slice(0, laneLimit);
	if (groups.has('') && !visibleLanes.some(it => !it.value)) {
		visibleLanes.push(groups.get(''));
	};
	// With no records, keep a plain date grid available for creating the first object.
	// It has no group heading, so it does not represent an empty Unassigned lane.
	const emptyWeek = ready && !lanes.length && !readonly && isAllowedObject() &&
		dateRelation && dates.some(day => !dateRelation.isReadonlyValue || day.isToday);
	if (emptyWeek) {
		visibleLanes.push({ value: '', days: new Map() });
	};

	const notify = (key: string) => Preview.toastShow({ text: translate(key) });

	const write = (id: string, details: { key: string, value: any }[]) => {
		if (!details.length || pending.current.has(id)) return;
		pending.current.add(id);
		C.ObjectListSetDetails([ id ], details, message => {
			pending.current.delete(id);
			if (message.error.code) notify('blockDataviewBoardDropFailed');
		});
	};

	const onRemove = (recordId: string, lane: Lane) => {
		if (!relation || !lane.value) return;
		const object = getGroupObject(lane.value);
		const valueName = object && !object._empty_ ? (relation.format == I.RelationType.Object ? U.Object.name(object) : object.name || lane.value) : lane.value;
		const readValues = () => {
			const liveRelation = S.Record.getRelationByKey(groupRelationKey);
			if (activeSubId.current != subId || liveRelation?.format != relation.format || pending.current.has(recordId)) return null;
			const current = S.Detail.get(subId, recordId, keys);
			return canWrite(readonlyRef.current, liveRelation, current) ? Relation.getArrayValue(current[groupRelationKey]) : null;
		};
		confirmRemoveGroupValue(lane.value, valueName, relation.name || groupRelationKey, readValues,
			value => write(recordId, [ { key: groupRelationKey, value } ]));
	};

	const onDragStart = (e: any, record: any, node: HTMLElement, day: CalendarDates[number], lane: Lane) => {
		S.Common.getRef('dragProvider')?.onDragStart(e, I.DropType.Record, [ record.id ], {
			getNode: () => node,
			onRecordDrop: (targetId: string, ids: string[], position: I.BlockPosition) => {
				const destination = parseWeekTarget(scope, targetId);
				if (!destination || !validDays.has(dayKey(destination.day)) || !ids.includes(record.id) || !groups.has(destination.lane)) return;
				const current = S.Detail.get(subId, record.id, keys);
				if (!canWrite(readonly, dateRelation, current) || pending.current.has(record.id)) return;
				const sameDay = dayKey(destination.day) == dayKey(day);
				const sameGroup = destination.lane == lane.value;
				const values = Relation.getArrayValue(current[groupRelationKey]).slice();
				const date = current[dateKey];
				const single = relation?.format == I.RelationType.Select || relation?.maxCount == 1;
				const valid = (action: LinkAction) => sameGroup || (canWrite(readonly, relation, current) && isResolvedGroup(destination.lane) &&
					changeLinks(values, lane.value, destination.lane, action, single ? 1 : relation.maxCount) !== null);
				const apply = (action: LinkAction) => {
					const latest = S.Detail.get(subId, record.id, keys);
					const liveValues = Relation.getArrayValue(latest[groupRelationKey]);
					if (activeSubId.current != subId || !canWrite(readonly, dateRelation, latest) || pending.current.has(record.id) || latest[dateKey] != date ||
						(!sameGroup && (!canWrite(readonly, relation, latest) || !valid(action) || liveValues.length != values.length || liveValues.some(it => !values.includes(it))))) {
						notify('blockDataviewBoardDropConflict');
						return;
					};
					const details = [];
					if (!sameGroup) {
						const value = changeLinks(liveValues, lane.value, destination.lane, action, single ? 1 : relation.maxCount);
						if (!value) return;
						details.push({ key: groupRelationKey, value });
					};
					// A lane change on the same day preserves the existing date, including its time.
					if (!sameDay || (sameGroup && destination.record && destination.record != current.id)) {
						const anchor = destination.record ? S.Detail.get(subId, destination.record, [ dateKey ]) : null;
						if (anchor?._empty_ || (anchor && U.Date.date('Y-n-j', anchor[dateKey]) != dayKey(destination.day))) return;
						details.push({ key: dateKey, value: dropTimestamp(destination.day, anchor?.[dateKey], position) });
					};
					write(current.id, details);
				};
				if (sameGroup || single || !lane.value || !destination.lane) {
					apply('move');
					return;
				};
				const anchor = destination.record ? U.Dom.get(`record-${targetId}`) : U.Dom.get(`week-cell-${weekTarget(scope, destination.day, destination.lane)}`);
				if (!anchor) return;
				const options = [
					{ id: 'move', action: 'move', name: translate('blockDataviewBoardMoveHere'), iconParam: { name: 'menu/action/move' }, disabled: !valid('move') },
					{ id: 'addLink', action: 'add', name: translate('blockDataviewBoardAddHere'), iconParam: { name: 'plus/menu' }, disabled: !valid('add') },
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
		if (!canCreate(day, lane)) return;
		const details: Record<string, number | string[]> = {};
		if (!dateRelation.isReadonlyValue) details[dateKey] = U.Date.timestamp(day.y, day.m, day.d, 12, 0, 0);
		if (canGroup) details[groupRelationKey] = lane.value ? [ lane.value ] : [];
		onCreate(details);
	};

	const canCreate = (day: CalendarDates[number], lane: Lane) => !readonly && isAllowedObject() &&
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
			{visibleLanes.map(lane => (
				<section className="weekGroup" key={lane.value}>
					{!emptyWeek && <div className="laneHeader"><Label lane={lane} /></div>}
					<div className="laneDays">
						{dates.map(day => {
							const key = dayKey(day);
							const cellId = weekTarget(scope, day, lane.value);
							const items = lane.days.get(key) || [];
							const limit = Math.max(preview, expanded[cellId] || 0);
							const cn = [ 'day', 'laneDay', day.isWeekend ? 'weekend' : '', day.isToday ? 'active' : '' ];
							return <div key={key} id={`week-cell-${cellId}`} className={cn.join(' ')} onDoubleClick={e => onAdd(e, day, lane)}>
								{canCreate(day, lane) && <Icon name="plus/menu" className="plus laneAdd" withBackground={true} tooltipParam={{ text: translate('commonNewObject') }} onClick={e => onAdd(e, day, lane)} />}
								<div className="items">
									{items.slice(0, limit).map(record => <WeekCard {...props} key={record.id} record={record} subId={subId}
										targetId={weekTarget(scope, day, lane.value, record.id)} colorRelationKey={colorRelationKey} canDrag={canDrag}
										grouped={true} onRemoveFromRow={lane.value && canWrite(readonly, relation, record) ? () => onRemove(record.id, lane) : undefined}
										onWeekDragStart={(e, record, node) => onDragStart(e, record, node, day, lane)} />)}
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
