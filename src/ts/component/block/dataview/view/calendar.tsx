import React, { forwardRef, useRef, useState, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useCallback } from 'react';
import { Select, Icon } from 'Component';
import Item from './calendar/item';
import GroupedWeek from './calendar/grouped';
import { NO_DATE_DAY } from './calendar/week';
import * as I from 'Interface';
import { getCalendarPreferenceKey, useCalendarPreferences, writeCalendarPreferences, getCalendarWeekRelationOptions, getCalendarWeek, getVisibleCalendarWeek, shiftCalendarWeek, selectCalendarMonth, formatCalendarWeekRange } from 'Lib/calendarWeek';

const PADDING = 16;
let weekInstanceSequence = 0;

const ViewCalendar = forwardRef<I.ViewRef, I.ViewComponent>((props, ref) => {

	const { rootId, block, isCollection, className, isInline, isPopup, getView, getTypeId, getTemplateId, getTarget } = props;
	const view = getView();
	const preferenceKey = getCalendarPreferenceKey(rootId, block.id, view.id);
	const preferences = useCalendarPreferences(preferenceKey);
	const week = preferences.period == 'week';
	const weekendsCollapsed = week && !preferences.showWeekends;
	const dateRelation = week ? S.Record.getRelationByKey(view.groupRelationKey) : null;
	const showNoDate = !!(week && preferences.showNoDate && dateRelation && !dateRelation.isReadonlyValue);
	const noDateCollapsed = showNoDate && preferences.noDateCollapsed;
	const groupRelationKey = week && preferences.groupRelationKey && getCalendarWeekRelationOptions(rootId, block.id, false).some(it => it.id == preferences.groupRelationKey) ? preferences.groupRelationKey : '';
	const colorRelationKey = week && preferences.colorRelationKey && getCalendarWeekRelationOptions(rootId, block.id, true).some(it => it.id == preferences.colorRelationKey) ? preferences.colorRelationKey : '';
	const [ value, setValue ] = useState(U.Date.now());
	const [ noDateCount, setNoDateCount ] = useState<{ scope: string; count: number }>(null);
	const nodeRef = useRef(null);
	const tableRef = useRef<HTMLDivElement>(null);
	const viewportRef = useRef<HTMLDivElement>(null);
	const weekendToggleRef = useRef<HTMLButtonElement>(null);
	const weekendTogglePending = useRef(false);
	const yearRef = useRef(null);
	const monthRef = useRef(null);
	const daysRef = useRef({});
	const groupedRef = useRef<I.ViewRef>(null);
	const scrollRef = useRef(false);
	const cn = [ 'viewContent', className ];
	const data = week ? getCalendarWeek(value) : U.Date.getCalendarMonth(value);
	const visibleDates = week ? getVisibleCalendarWeek(data, preferences.showWeekends) : data;
	const noDate = { ...NO_DATE_DAY, wd: 0, ts: 0, isToday: false, isWeekend: false };
	const displayDates = showNoDate ? [ noDate, ...visibleDates ] : visibleDates;
	const weekInstanceId = useMemo(() => String(++weekInstanceSequence), [ rootId, block.id, view.id, view.groupRelationKey, week, groupRelationKey, week ? data[0]?.ts : 0, week && preferences.showWeekends, showNoDate ]);
	const days = U.Date.getWeekDays().filter(day => !week || preferences.showWeekends || day.id < 6);
	const weekColumns = week ? ({
		'--calendar-week-columns': visibleDates.length,
		'--calendar-week-nodate-width': showNoDate ? (noDateCollapsed ? '36px' : '180px') : '0px',
		'--calendar-week-weekend-rail-width': weekendsCollapsed ? '36px' : '0px',
	} as React.CSSProperties) : undefined;
	const onNoDateCount = useCallback((count: number) => setNoDateCount({ scope: weekInstanceId, count }), [ weekInstanceId ]);
	const noDateToggleLabel = translate(noDateCollapsed ? 'blockDataviewCalendarExpandNoDate' : 'blockDataviewCalendarCollapseNoDate');
	const months = U.Date.getMonths();
	const years = useMemo(() => U.Date.getYears(0, 3000), []);

	let { m, y } = U.Date.getDateParam(value);

	if (week) {
		cn.push('calendarWeek');
		if (showNoDate) cn.push('calendarWeekHasNoDate');
		if (noDateCollapsed) cn.push('calendarWeekNoDateCollapsed');
		if (weekendsCollapsed) cn.push('calendarWeekWeekendsCollapsed');
	};
	if (groupRelationKey) {
		cn.push('calendarWeekGrouped');
	};

	const load = () => {
		if (groupRelationKey) {
			groupedRef.current?.load();
			return;
		};

		for (const key in daysRef.current) {
			daysRef.current[key]?.load();
		};
	};

	const onToggleWeekends = (e: React.MouseEvent) => {
		e.stopPropagation();
		weekendTogglePending.current = true;
		writeCalendarPreferences(preferenceKey, { showWeekends: weekendsCollapsed });
	};

	useLayoutEffect(() => {
		if (!week || !weekendTogglePending.current) return;
		weekendTogglePending.current = false;
		const viewport = viewportRef.current;
		if (viewport && !weekendsCollapsed) {
			// Restoring the weekend places Saturday (and Sunday for Monday-first
			// calendars) in the newly expanded visible part of the scroll viewport.
			viewport.scrollLeft = viewport.scrollWidth - viewport.clientWidth;
		};
		weekendToggleRef.current?.focus({ preventScroll: true });
	}, [ week, weekendsCollapsed ]);

	const weekendToggleLabel = translate(weekendsCollapsed ? 'blockDataviewCalendarShowWeekends' : 'blockDataviewCalendarHideWeekends');
	const WeekendToggle = (
		<button type="button" ref={weekendToggleRef} className="weekendToggle" aria-expanded={!weekendsCollapsed}
			aria-label={weekendToggleLabel} title={weekendToggleLabel}
			onMouseDown={e => e.stopPropagation()} onClick={onToggleWeekends}>
			<Icon name="arrow/doubleChevron" size={20} />
		</button>
	);

	const onArrow = (dir: number) => {
		if (week) {
			setValue(anchor => shiftCalendarWeek(anchor, dir));
			return;
		};

		m += dir;

		if (m < 0) {
			m = 12;
			y--;
		};

		if (m > 12) {
			m = 1;
			y++;
		};

		setValue(U.Date.timestamp(y, m, 1));
	};

	const onToday = () => {
		scrollRef.current = !week;
		setValue(U.Date.now());
	};

	const onMonthOrYear = (year: number, month: number) => {
		setValue(anchor => week ? selectCalendarMonth(anchor, year, month) : U.Date.timestamp(year, month, 1));
	};

	const onCreate = (details: any) => {
		const objectId = getTarget().id;
		const flags: I.ObjectFlag[] = [ I.ObjectFlag.SelectTemplate ];
		const type = S.Record.getTypeById(getTypeId());
		const templateId = getTemplateId();

		details = Object.assign(Dataview.getDetails(rootId, block.id, objectId, view.id), details);
		if (week && dateRelation?.isReadonlyValue) delete details[view.groupRelationKey];

		if (isCollection) {
			details.createdInContext = objectId;
		};

		C.ObjectCreate(details, flags, templateId, type?.uniqueKey, S.Common.space, (message: any) => {
			if (message.error.code) {
				return;
			};

			const object = message.details;

			if (isCollection) {
				C.ObjectCollectionAdd(objectId, [ object.id ]);
			};

			U.Object.openConfig(null, object);
			analytics.createObject(object.type, object.layout, analytics.route.calendar, message.middleTime);
		});
	};

	const scrollToday = () => {
		const node = nodeRef.current;
		if (!node) return;

		const el = U.Dom.select('.day.active', node);
		if (!el) return;

		const scroll = U.Dom.select('.body', node);
		if (!scroll) return;

		const st = scroll.scrollTop;
		const ch = U.Dom.contentHeight(scroll);
		const pt = el.offsetTop;
		const eh = el.offsetHeight;
		const top = Math.max(0, st + pt + eh - ch);

		scroll.scrollTop = top;
	};

	const resize = () => {
		if (isInline) {
			return;
		};

		const node = nodeRef.current;
		if (!node) return;

		const wrap = U.Dom.select('.wrap', node);
		const container = U.Dom.getPageContainer(isPopup);
		const mw = (container?.clientWidth ?? 0) - PADDING * 2;
		const day = U.Dom.select('.day', node);
		const menu = S.Menu.get('calendarDay');

		if (wrap) {
			U.Dom.css(wrap, { width: `${mw}px`, marginLeft: `${-J.Size.blockMenu + PADDING}px` });
		};
		if (!week) {
			U.Dom.eventDispatch(window, 'resize');
		};

		if (menu && !menu.param.data.fromWidget && day) {
			S.Menu.update('calendarDay', { width: day.offsetWidth + 8 });
		};
	};

	useLayoutEffect(() => {
		if (!week || isInline) {
			return;
		};
		const table = tableRef.current;
		const container = U.Dom.getPageContainer(isPopup);
		if (!table || !container) {
			return;
		};

		const fitWeek = () => {
			const offset = table.getBoundingClientRect().top - container.getBoundingClientRect().top - container.clientTop + container.scrollTop;
			let bottomSpace = 0;
			for (let el = table.parentElement; el && el != container; el = el.parentElement) {
				const style = getComputedStyle(el);
				bottomSpace += (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0) + (parseFloat(style.marginBottom) || 0);
			};
			const height = `${Math.max(0, Math.floor(container.clientHeight - offset - bottomSpace))}px`;
			if (table.style.minHeight != height) {
				table.style.minHeight = height;
			};
		};

		// The page and the elements preceding the grid can resize independently of
		// the viewport (cover, object header, view controls and filters).
		const observer = new ResizeObserver(fitWeek);
		observer.observe(container);
		for (let el: HTMLElement = table; el && el != container; el = el.parentElement) {
			observer.observe(el);
			for (let previous = el.previousElementSibling; previous; previous = previous.previousElementSibling) {
				observer.observe(previous);
			};
		};
		fitWeek();

		return () => {
			observer.disconnect();
			table.style.removeProperty('min-height');
		};
	}, [ week, isInline, isPopup, rootId, block.id, view.id ]);

	useEffect(() => {
		monthRef.current?.setValue(m);
		yearRef.current.setValue(y);

		if (scrollRef.current && !week) {
			scrollToday();
			scrollRef.current = false;
		};
	}, [ value ]);

	const getDayClassName = (item: typeof data[number], index: number): string => {
		const classes = [ `c${item.wd}` ];
		if (!week && m != item.m) classes.push('other');
		if (item.isToday) classes.push('active');
		if (item.isWeekend) classes.push('weekend');
		if (week && !item.wd) classes.push('noDate');
		if (index < 7) classes.push('first');
		return classes.join(' ');
	};

	useImperativeHandle(ref, () => ({
		load,
		resize,
	}));

	return (
		<div ref={nodeRef}>
			<div id="dateSelect" className={week ? 'dateSelect calendarWeekDateSelect' : 'dateSelect'}>
				<div className="side left">
					<Select 
						ref={monthRef}
						id={`block-${block.id}-calendar-month`}
						value={m} 
						options={months} 
						className="month" 
						onChange={m => onMonthOrYear(y, m)}
					/>
					<Select 
						ref={yearRef}
						id={`block-${block.id}-calendar-year`}
						value={y} 
						options={years} 
						className="year" 
						onChange={y => onMonthOrYear(y, m)}
					/>
					{week ? <span className="weekRange" aria-live="polite">{formatCalendarWeekRange(data, S.Common.interfaceLang)}</span> : null}
					{dateRelation?.isReadonlyValue ? (
						<span className="readOnlyDate" title={translate('blockDataviewCalendarReadOnlyDateHint')}>
							{U.String.sprintf(translate('blockDataviewCalendarReadOnlyDate'), dateRelation.name)}
						</span>
					) : null}
				</div>

				<div className="side right">
					<Icon
						name="arrow/calendar"
						className="arrow left"
						withBackground={true}
						onClick={() => onArrow(-1)}
					/>
					<div className="btn" onClick={onToday}>{translate('commonToday')}</div>
					<Icon
						name="arrow/calendar"
						className="arrow right"
						withBackground={true}
						onClick={() => onArrow(1)}
					/>
				</div>
			</div>

			<div ref={viewportRef} className={week ? 'wrap calendarWeekScroll' : 'wrap'}
				onScroll={week ? () => S.Common.getRef('dragProvider')?.onScroll() : undefined}>
				<div className={cn.join(' ')} style={weekColumns}>
					<div ref={tableRef} className="table">
						<div className="head">
							{showNoDate && (
								<div className="item noDate">
									<button type="button" className="noDateToggle" aria-expanded={!noDateCollapsed}
										aria-label={noDateToggleLabel} title={noDateToggleLabel}
										onMouseDown={e => e.stopPropagation()}
										onClick={e => {
											e.stopPropagation();
											writeCalendarPreferences(preferenceKey, { noDateCollapsed: !noDateCollapsed });
										}}>
										<Icon name="arrow/doubleChevron" size={20} />
									</button>
									<span className="noDateLabel">
										{translate('blockDataviewCalendarNoDate')}
										{noDateCollapsed && noDateCount?.scope == weekInstanceId ? ` (${noDateCount.count})` : ''}
									</span>
								</div>
							)}
							{days.map((item, i) => {
								const saturday = week && item.id == 6;
								return (
									<div key={item.id} className={`item c${i}${saturday ? ' weekendHeading' : ''}`}>
										{saturday && WeekendToggle}
										{item.name.substring(0, 2)}
									</div>
								);
							})}
							{weekendsCollapsed && <div className="item weekendRail">{WeekendToggle}</div>}
						</div>

						{groupRelationKey ? (
							<>
								<div className="weekDateHead">
									{showNoDate && <div className="day noDate" />}
									{visibleDates.map((item, i) => (
											<div key={item.ts} className={`day ${getDayClassName(item, i)}`}>
												<div className="head">
													<div className="number" onClick={() => U.Object.openDateByTimestamp(view.groupRelationKey, U.Date.timestamp(item.y, item.m, item.d, 12), 'config')}>
														<div className="inner">{item.d}</div>
													</div>
												</div>
											</div>
										))}
								</div>
								<GroupedWeek key={[ view.id, view.groupRelationKey, groupRelationKey, data[0].ts ].join('-')} ref={groupedRef} {...props} dates={data} visibleDates={visibleDates} showNoDate={showNoDate} noDateCollapsed={noDateCollapsed} onNoDateCount={onNoDateCount} weekInstanceId={weekInstanceId} groupRelationKey={groupRelationKey} colorRelationKey={colorRelationKey} onCreate={onCreate} />
							</>
						) : <div className="body">
							{displayDates.map((item, i) => {
								const current = [ item.d, item.m, item.y ].join('-');

								return (
									<Item 
										ref={ref => {
											if (ref) daysRef.current[current] = ref;
											else delete daysRef.current[current];
										}}
										key={`${preferences.period}-${current}`}
										{...props} 
										{...item} 
										week={week}
										weekInstanceId={weekInstanceId}
										noDateCollapsed={noDateCollapsed}
										onNoDateCount={onNoDateCount}
										colorRelationKey={colorRelationKey}
										className={getDayClassName(item, i)}
										onCreate={onCreate}
									/>
								);
							})}
						</div>}
					</div>
				</div>
			</div>
		</div>
	);

});

export default ViewCalendar;
