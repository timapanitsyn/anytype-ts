import React, { forwardRef, useRef, useEffect, useImperativeHandle, useState } from 'react';
import { Label, Icon, MenuItemVertical } from 'Component';
import * as I from 'Interface';
import { cardColorRelationTypes, getCardColorOptions } from 'Lib/cardColor';
import { getEffectiveBoardView, getObjectBoardOptions, readBoardPreferences, writeBoardPreferences } from 'Lib/boardGrouping';
import { getCalendarPreferenceKey, useCalendarPreferences, readCalendarPreferences, writeCalendarPreferences, getCalendarWeekRelationOptions, getCalendarWeekRelationTypes } from 'Lib/calendarWeek';
import { getBlackboardPreferenceKey, isBlackboardEnabled, setBlackboardEnabled, useBlackboardLayout, getBlackboardColorRelationKey, setBlackboardColorRelationKey, useBlackboardColorRelationKey, getBlackboardConnectionsMode, setBlackboardConnectionsMode, useBlackboardConnectionsMode } from '../../../block/dataview/view/blackboard/layoutPreference';

const MenuViewLayout = forwardRef<I.MenuRef, I.Menu>((props, ref) => {

	const { param, setActive, onKeyDown, getId, getSize, position } = props;
	const { data, className, classNameWrap } = param;
	const { rootId, blockId, readonly, onSave, onSelect, isInline, getTarget } = data;
	const view = data.view.get();
	const blackboardKey = getBlackboardPreferenceKey(rootId, blockId, view.id);
	const blackboardEnabled = useBlackboardLayout(blackboardKey);
	useBlackboardColorRelationKey(blackboardKey);
	useBlackboardConnectionsMode(blackboardKey);
	const calendarPreferenceKey = getCalendarPreferenceKey(rootId, blockId, view.id);
	useCalendarPreferences(calendarPreferenceKey);
	const n = useRef(-1);
	const menuContext = useRef(null);
	const isReadonly = readonly || !S.Block.checkFlags(rootId, blockId, [ I.RestrictionDataview.View ]);
	const block = S.Block.getLeaf(rootId, blockId);
	const saveParam = useRef<any>({});
	const { type } = saveParam.current;
	const [ dummy, setDummy ] = useState(0);
	const isUnmountedRef = useRef(false);
	const hasLocalChanges = useRef(false);
	const hasNativeChanges = useRef(false);

	useEffect(() => {
		saveParam.current = U.Common.objectCopy(data.view.get());
		setDummy(dummy + 1);
		rebind();
		position();

		return () => {
			isUnmountedRef.current = true;

			unbind();
			if (!hasLocalChanges.current || hasNativeChanges.current) {
				save();
			};
			menuClose();
		};
	}, []);

	useEffect(() => {
		setActive();
		position();
	});

	const rebind = () => {
		unbind();

		U.Dom.addEvent(window, 'keydown', onKeyDownHandler);
		window.setTimeout(() => setActive(), 15);
	};
	
	const unbind = () => {
		U.Dom.removeEvent(window, 'keydown', onKeyDownHandler);
	};
	
	const onKeyDownHandler = (e: any) => {
		// A leaked window listener must never act for a dead menu — bail before
		// any preventDefault or it silently eats the key app-wide until restart
		if (isUnmountedRef.current) {
			return;
		};

		const item = getItems()[n.current];

		let ret = false;

		if (item) {
			keyboard.shortcut('space', e, () => {
				if (item.id == 'calendarShowNoDate') {
					e.preventDefault();
					onSwitch(e, item.id, !item.switchValue);
					ret = true;
				} else if ([ 'hideIcon', 'coverFit', 'wrapContent' ].includes(item.id)) {
					e.preventDefault();

					onSwitch(e, item.id, !view[item.id]);
					ret = true;
				};
			});
		};

		if (ret) {
			return;
		};

		onKeyDown(e);
	};

	const save = (withName?: boolean, onSuccess?: () => void) => {
		if (!block || !view || isReadonly) {
			return;
		};
	
		hasNativeChanges.current = true;
		const isBoard = saveParam.current.type == I.ViewType.Board;
		const isCalendar = saveParam.current.type == I.ViewType.Calendar;
		const clearGroups = isBoard && saveParam.current.groupRelationKey && (view.groupRelationKey != saveParam.current.groupRelationKey);

		if (isBoard || isCalendar) {
			const groupOptions = Relation.getGroupOptions(rootId, blockId, saveParam.current.type);
			if (!groupOptions.map(it => it.id).includes(saveParam.current.groupRelationKey)) {
				saveParam.current.groupRelationKey = Relation.getGroupOption(rootId, blockId, saveParam.current.type, saveParam.current.groupRelationKey)?.id;
			};
		};

		if (withName) {
			saveParam.current.name = getViewName();
			view.name = saveParam.current.name;
		};

		Dataview.viewUpdate(rootId, blockId, view.id, saveParam.current, (message: any) => {
			if (!message?.error?.code) onSuccess?.();
			if (clearGroups) {
				Dataview.groupUpdate(rootId, blockId, view.id, []);
				C.BlockDataviewGroupOrderUpdate(rootId, blockId, { viewId: view.id, groups: [] }, () => {
					onSave?.();
					U.Dom.eventDispatch(window, 'updateDataviewData');
				});
			} else {
				onSave?.();
				U.Dom.eventDispatch(window, 'updateDataviewData');
			};
		});

		setDummy(dummy + 1);
	};

	const getLocalOptions = (id: string) => {
		if (id == 'blackboardConnectionsMode') {
			return [
				{ id: 'shared', name: translate('blockDataviewBlackboardConnectionsShared') },
				{ id: 'board', name: translate('blockDataviewBlackboardConnectionsBoard') },
			];
		};
		if (id == 'calendarPeriod') {
			return [
				{ id: 'month', name: translate('menuDataviewViewEditCalendarMonth') },
				{ id: 'week', name: translate('menuDataviewViewEditCalendarWeek') },
			];
		};
		const relations = [ 'boardColorRelationKey', 'blackboardColorRelationKey' ].includes(id) ? getCardColorOptions(rootId, blockId, getTarget()?.id) : getCalendarWeekRelationOptions(rootId, blockId, id == 'calendarColorRelationKey');
		const options: any[] = [ { id: 'none', name: translate('menuDataviewViewEditCalendarNone') }, ...relations ];
		if (!isReadonly) options.push({ isDiv: true }, { id: 'addRelation', iconParam: { name: 'plus/menu' }, name: translate('commonAddRelation') });
		return options;
	};

	const getLocalOptionValue = (id: string): string => {
		if (id == 'boardColorRelationKey') return readBoardPreferences(rootId, blockId, view.id).colorRelationKey || 'none';
		if (id == 'blackboardColorRelationKey') return getBlackboardColorRelationKey(blackboardKey) || 'none';
		if (id == 'blackboardConnectionsMode') return getBlackboardConnectionsMode(blackboardKey);
		const preferences = readCalendarPreferences(calendarPreferenceKey);
		if (id == 'calendarPeriod') return preferences.period;
		if (id == 'calendarGroupRelationKey') return preferences.groupRelationKey || 'none';
		return preferences.colorRelationKey || 'none';
	};

	const setLocalOption = (id: string, value: string) => {
		hasLocalChanges.current = true;
		if (id == 'boardColorRelationKey') {
			writeBoardPreferences(rootId, blockId, view.id, { colorRelationKey: value == 'none' ? '' : value });
		} else if (id == 'blackboardColorRelationKey') {
			setBlackboardColorRelationKey(blackboardKey, value == 'none' ? '' : value);
		} else if (id == 'blackboardConnectionsMode') {
			setBlackboardConnectionsMode(blackboardKey, value == 'board' ? 'board' : 'shared');
		} else if (id == 'calendarPeriod') {
			writeCalendarPreferences(calendarPreferenceKey, { period: value == 'week' ? 'week' : 'month' });
		} else if (id == 'calendarGroupRelationKey') {
			writeCalendarPreferences(calendarPreferenceKey, { groupRelationKey: value == 'none' ? '' : value });
		} else {
			writeCalendarPreferences(calendarPreferenceKey, { colorRelationKey: value == 'none' ? '' : value });
		};
	};

	const getSections = () => {
		const { type, coverRelationKey, cardSize, listSize, coverFit, wrapContent, groupRelationKey, endRelationKey, groupBackgroundColors, hideIcon, pageLimit } = saveParam.current;
		const isGrid = type == I.ViewType.Grid;
		const isList = type == I.ViewType.List;
		const isGallery = type == I.ViewType.Gallery;
		const isBoard = type == I.ViewType.Board;
		const isCalendar = type == I.ViewType.Calendar;
		const isGraph = type == I.ViewType.Graph;
		const isBlackboard = isGraph && blackboardEnabled;
		const isTimeline = type == I.ViewType.Timeline;
		const coverOption = Relation.getCoverOptions(rootId, blockId).find(it => it.id == coverRelationKey);

		let settings: any[] = [];

		if (isGrid) {
			settings.push({ 
				id: 'wrapContent', name: translate('menuDataviewViewEditWrapContent'), withSwitch: true, switchValue: wrapContent,
				onSwitch: (e: any, v: boolean) => onSwitch(e, 'wrapContent', v),
			});
		};

		if (isList) {
			const listSizeOption = Relation.getListSizeOptions().find(it => it.id == listSize);

			settings = settings.concat([
				{ id: 'listSize', name: translate('menuDataviewViewEditListSize'), caption: (listSizeOption ? listSizeOption.name : translate('commonSelect')), arrow: true },
			]);
		};

		if (isGallery) {
			const sizeOption = Relation.getSizeOptions().find(it => it.id == cardSize);

			settings = settings.concat([
				{ id: 'cardSize', name: translate('menuDataviewViewEditCardSize'), caption: (sizeOption ? sizeOption.name : translate('commonSelect')), arrow: true },
			]);
		};

		if (isBoard || isGallery) {
			settings = settings.concat([
				{ id: 'coverRelationKey', name: translate('menuDataviewViewEditCover'), caption: (coverOption ? coverOption.name : translate('commonSelect')), arrow: true },
				{ 
					id: 'coverFit', name: translate('menuDataviewViewEditFitMedia'), withSwitch: true, switchValue: coverFit,
					onSwitch: (e: any, v: boolean) => onSwitch(e, 'coverFit', v),
				}
			]);
		};

		if (isBoard || isCalendar || isTimeline) {
			const selected = readBoardPreferences(rootId, blockId, view.id).relationKey;
			const localOption = isBoard ? getObjectBoardOptions(rootId, blockId, getTarget()?.id).find(it => it.id == selected) : null;
			const groupOption = localOption || Relation.getGroupOption(rootId, blockId, type, groupRelationKey);

			let name = '';
			if (isBoard)	 name = translate('menuDataviewViewEditGroupBy');
			if (isCalendar)	 name = translate('menuDataviewViewEditDate');
			if (isTimeline)	 name = translate('menuDataviewViewEditStartDate');	

			settings.push({ 
				id: 'groupRelationKey', 
				name, 
				caption: (groupOption ? groupOption.name : translate('commonSelect')), 
				arrow: true,
			});
		};

		const getSetting = (id: string, name: string) => {
			const value = getLocalOptionValue(id);
			return {
				id, name, arrow: true,
				caption: (value == 'none' ? '' : getLocalOptions(id).find(it => it.id == value)?.name) || translate('menuDataviewViewEditCalendarNone'),
			};
		};
		if (isBoard) {
			settings.push(getSetting('boardColorRelationKey', translate('menuDataviewViewEditCalendarColor')));
		};
		if (isBlackboard) {
			settings.push(getSetting('blackboardColorRelationKey', translate('menuDataviewViewEditCalendarColor')));
			settings.push(getSetting('blackboardConnectionsMode', translate('blockDataviewBlackboardConnections')));
		};

		if (isCalendar) {
			settings.push(getSetting('calendarPeriod', translate('menuDataviewViewEditCalendarDisplay')));
			if (getLocalOptionValue('calendarPeriod') == 'week') {
				settings.push(getSetting('calendarGroupRelationKey', translate('menuDataviewViewEditCalendarGroup')));
				settings.push(getSetting('calendarColorRelationKey', translate('menuDataviewViewEditCalendarColor')));
				const preferences = readCalendarPreferences(calendarPreferenceKey);
				const dateRelation = S.Record.getRelationByKey(groupRelationKey);
				if (dateRelation && !dateRelation.isReadonlyValue) {
					settings.push({
						id: 'calendarShowNoDate', name: translate('menuDataviewViewEditCalendarShowNoDate'),
						withSwitch: true, switchValue: preferences.showNoDate,
						onSwitch: (e: any, v: boolean) => onSwitch(e, 'calendarShowNoDate', v),
					});
				};
			};
		};

		if (isTimeline) {
			const endOption = Relation.getGroupOption(rootId, blockId, type, endRelationKey);

			settings.push({
				id: 'endRelationKey',
				name: translate('menuDataviewViewEditEndDate'),
				caption: (endOption ? endOption.name : translate('commonSelect')),
				arrow: true,
			});
		};

		const effectiveGroupKey = isBoard ? getEffectiveBoardView(rootId, blockId, saveParam.current, getTarget()?.id)?.groupRelationKey : '';
		if (isBoard && cardColorRelationTypes.includes(S.Record.getRelationByKey(effectiveGroupKey)?.format)) {
			settings.push({ 
				id: 'groupBackgroundColors', 
				name: translate('menuDataviewViewEditColorColumns'), 
				withSwitch: true, 
				switchValue: groupBackgroundColors,
				onSwitch: (e: any, v: boolean) => onSwitch(e, 'groupBackgroundColors', v),
			});
		};

		if (!isGraph || isBlackboard) {
			settings.push({
				id: 'hideIcon', name: translate('menuDataviewViewEditShowIcon'), withSwitch: true, switchValue: !hideIcon,
				onSwitch: (e: any, v: boolean) => onSwitch(e, 'hideIcon', !v),
			});
		} else if (!isBlackboard) {
			settings.push({ id: 'graphSettings', name: translate('commonSettings'), arrow: true });
		};

		if (!isBlackboard && (isInline || isBoard || isGallery)) {
			const options = Relation.getPageLimitOptions(type, isInline);
			settings.push({ id: 'pageLimit', name: translate('menuDataviewViewEditPageLimit'), caption: (pageLimit || options[0].id), arrow: true });
		};

		let sections: any[] = [ 
			{ id: 'settings', name: '', children: settings }
		];

		sections = sections.map((s: any) => {
			s.children = s.children.filter(it => it);
			return s;
		}).filter(s => !!s.children.length);

		return sections;
	};

	const getItems = () => {
		const sections = getSections();
		
		let items: any[] = [];
		for (const section of sections) {
			items = items.concat(section.children);
		};
		
		return items;
	};

	const onMouseEnter = (e: any, item: any) => {
		if (!keyboard.isMouseDisabled) {
			onOver(e, item);
			props.setActive(item, false);
		};
	};

	const getGroupOptions = () => {
		const { type } = saveParam.current;

		let options = Relation.getGroupOptions(rootId, blockId, type);
		if (type == I.ViewType.Board) options = options.concat(getObjectBoardOptions(rootId, blockId, getTarget()?.id));

		if (!isReadonly) {
			options = options.concat([
				{ isDiv: true },
				{ id: 'addRelation', iconParam: { name: 'plus/menu' }, name: translate('commonAddRelation') },
			]);
		};

		return options;
	};

	const onOver = (e: any, item: any) => {
		if (!item.arrow || isReadonly) {
			S.Menu.closeAll(J.Menu.viewEdit);
			return;
		};

		const { type, groupRelationKey } = saveParam.current;
		const element = `#${getId()} #item-${U.Common.esc(item.id)}`;
		const groupOptions = getGroupOptions();

		const menuParam: I.MenuParam = { 
			menuKey: item.id,
			className, 
			classNameWrap,
			element,
			offsetX: getSize().width,
			vertical: I.MenuDirection.Center,
			isSub: true,
			onOpen: context => {
				U.Dom.addClass(U.Dom.select(element), 'active');
				menuContext.current = context;
			},
			onClose: () => {
				U.Dom.removeClass(U.Dom.select(element), 'active');
				menuContext.current = null;
			},
			rebind,
			parentId: props.id,
			data: {
				value: saveParam.current[item.id],
				noClose: true,
				onSelect: (e: any, el: any) => {
					if (el.id == 'addRelation') {
						onAddRelation(item.id);
					} else {
						saveParam.current[item.id] = (el.id == 'none' ? '' : el.id);
						save();
						menuContext.current?.close();
					};
				},
			},
		};

		let menuId = '';

		switch (item.id) {
			case 'calendarPeriod':
			case 'calendarGroupRelationKey':
			case 'calendarColorRelationKey':
			case 'blackboardColorRelationKey':
			case 'blackboardConnectionsMode':
			case 'boardColorRelationKey': {
				menuId = 'select';
				const options = getLocalOptions(item.id);
				const value = getLocalOptionValue(item.id);
				menuParam.data = Object.assign(menuParam.data, {
					value: options.some(it => it.id == value) ? value : 'none',
					options,
					onSelect: (e: any, el: any) => {
						if (el.id == 'addRelation') {
							onAddRelation(item.id);
						} else {
							setLocalOption(item.id, el.id);
							menuContext.current?.close();
						};
					},
				});
				break;
			};
			case 'coverRelationKey': {
				menuId = 'select';
				menuParam.data = Object.assign(menuParam.data, {
					options: Relation.getCoverOptions(rootId, blockId),
				});
				break;
			};

			case 'groupRelationKey': {
				menuId = 'select';
				menuParam.data = Object.assign(menuParam.data, {
					value: (type == I.ViewType.Board ? getObjectBoardOptions(rootId, blockId, getTarget()?.id).find(it => it.id == readBoardPreferences(rootId, blockId, view.id).relationKey)?.id : '') || Relation.getGroupOption(rootId, blockId, type, groupRelationKey)?.id,
					options: groupOptions,
					onSelect: (e: any, el: any) => {
						if (el.id == 'addRelation') {
							onAddRelation(item.id);
							return;
						};
						if (type == I.ViewType.Board && getObjectBoardOptions(rootId, blockId, getTarget()?.id).some(it => it.id == el.id)) {
							hasLocalChanges.current = true;
							writeBoardPreferences(rootId, blockId, view.id, { relationKey: el.id });
						} else {
							if (type == I.ViewType.Board) writeBoardPreferences(rootId, blockId, view.id, { relationKey: '' });
							saveParam.current[item.id] = el.id;
							save();
						};
						menuContext.current?.close();
					},
				});
				break;
			};

			case 'endRelationKey': {
				menuId = 'select';
				menuParam.data = Object.assign(menuParam.data, {
					value: Relation.getGroupOption(rootId, blockId, type, saveParam.current.endRelationKey)?.id,
					options: groupOptions,
				});
				break;
			};

			case 'pageLimit': {
				menuId = 'select';
				menuParam.data = Object.assign(menuParam.data, {
					options: Relation.getPageLimitOptions(type, isInline),
				});
				break;
			};

			case 'listSize': {
				menuId = 'select';
				menuParam.data = Object.assign(menuParam.data, {
					value: String(saveParam.current.listSize),
					options: Relation.getListSizeOptions(),
				});
				break;
			};

			case 'cardSize': {
				menuId = 'select';
				menuParam.data = Object.assign(menuParam.data, {
					value: String(saveParam.current.cardSize),
					options: Relation.getSizeOptions(),
				});
				break;
			};

			case 'graphSettings': {
				menuId = 'graphSettings';
				menuParam.subIds = J.Menu.graphSettings;
				menuParam.data = Object.assign(menuParam.data, {
					storageKey: J.Constant.graphId.dataview,
				});
				break;
			};
		};

		if (menuId && !S.Menu.isOpen(menuId, item.id)) {
			S.Menu.closeAll(J.Menu.viewEdit, () => {
				S.Menu.open(menuId, menuParam);
			});
		};
	};

	const onAddRelation = (id: string) => {
		if (!menuContext.current) {
			return;
		};

		const relations = Dataview.viewGetRelations(rootId, blockId, view);
		const object = S.Detail.get(rootId, rootId);
		const { getId, getSize, close } = menuContext.current;
		const isLocalOption = [ 'calendarGroupRelationKey', 'calendarColorRelationKey', 'boardColorRelationKey', 'blackboardColorRelationKey' ].includes(id);
		const types = isLocalOption ? getCalendarWeekRelationTypes(id != 'calendarGroupRelationKey') : Relation.getGroupTypes(type);
		if (!isLocalOption && type == I.ViewType.Board) types.push(I.RelationType.Object);
		if (isLocalOption) hasLocalChanges.current = true;

		S.Menu.open('relationSuggest', { 
			className, 
			classNameWrap,
			element: `#${getId()} #item-addRelation`,
			offsetX: getSize().width,
			vertical: I.MenuDirection.Top,
			offsetY: 36,
			noAnimation: true,
			noFlipY: true,
			data: {
				...data,
				menuIdEdit: 'dataviewRelationEdit',
				filter: '',
				ref: 'dataview',
				types,
				restrictCreateTypes: isLocalOption,
				skipKeys: relations.map(it => it.relationKey),
				addCommand: (rootId: string, blockId: string, relation: any, onChange: (message: any) => void) => {
					if (isLocalOption && !types.includes(Number(relation.format ?? relation.relationFormat))) return;
					Dataview.addTypeOrDataviewRelation(rootId, blockId, relation, object, view, relations.length, (message: any) => {
						if (message?.error?.code) return;
						if (isLocalOption) {
							setLocalOption(id, relation.relationKey);
						} else if (type == I.ViewType.Board && relation.format == I.RelationType.Object) {
							hasLocalChanges.current = true;
							writeBoardPreferences(rootId, blockId, view.id, { relationKey: relation.relationKey });
						} else {
							if (type == I.ViewType.Board) writeBoardPreferences(rootId, blockId, view.id, { relationKey: '' });
							saveParam.current[id] = relation.relationKey;
							save();
						};
						close();
						onChange?.(message);
					});
				},
			}
		});
	};

	const onSwitch = (e: any, key: string, v: boolean) => {
		if (key == 'calendarShowNoDate') {
			if (isReadonly) return;
			const relation = S.Record.getRelationByKey(saveParam.current.groupRelationKey);
			if (!relation || relation.isReadonlyValue) return;
			hasLocalChanges.current = true;
			writeCalendarPreferences(calendarPreferenceKey, { showNoDate: v });
			return;
		};
		saveParam.current[key] = v;
		save();
	};

	const onClick = (e: any, item: any) => {
		if (isReadonly || item.arrow) {
			return;
		};

		if (item.sectionId == 'type') {
			let withName = false;
			const previousType = saveParam.current.type;
			const previousBlackboard = isBlackboardEnabled(blackboardKey);
			const nextBlackboard = item.blackboard === true;
			const defaultName = (type: I.ViewType, blackboard: boolean) => type === I.ViewType.Graph && blackboard ? translate('blockDataviewBlackboardSwitch') : Dataview.defaultViewName(type);

			if (saveParam.current.name == defaultName(previousType, previousBlackboard)) {
				saveParam.current.name = defaultName(item.id, nextBlackboard);
				withName = true;
			};

			saveParam.current.type = item.id;
			n.current = -1;
			if (previousType === item.id && !withName && previousBlackboard !== nextBlackboard) {
				hasLocalChanges.current = true;
				setBlackboardEnabled(blackboardKey, nextBlackboard);
			} else {
				save(withName, () => setBlackboardEnabled(blackboardKey, nextBlackboard));
			};

			const object = getTarget();

			analytics.event('ChangeViewType', {
				type: item.id,
				objectType: object.type,
				embedType: analytics.embedType(isInline),
			});
		}

		onSelect?.();
	};

	const getViewName = (name?: string) => {
		return (name || saveParam.current.name || Dataview.defaultViewName(saveParam.current.type)).trim();
	};

	const menuClose = () => {
		S.Menu.closeAll(J.Menu.viewEdit);
	};

	const sections = getSections();
	const viewIconMap = {
		[I.ViewType.Grid]: 'dataview/view/grid',
		[I.ViewType.List]: 'dataview/view/list',
		[I.ViewType.Gallery]: 'dataview/view/gallery',
		[I.ViewType.Board]: 'dataview/view/kanban',
		[I.ViewType.Calendar]: 'dataview/view/calendar',
		[I.ViewType.Graph]: 'dataview/view/graph',
	};

	const layouts = U.Menu.getViews().map((it: any) => {
		it.sectionId = 'type';
		it.icon = viewIconMap[it.id] || `view c${it.id}`;
		return it;
	});
	layouts.push({ id: I.ViewType.Graph, name: translate('blockDataviewBlackboardSwitch'), sectionId: 'type', icon: 'dataview/view/blackboard', blackboard: true });

	const Layout = (item: any) => {
		const cn = [ 'layout' ];

		if (type == item.id && (type !== I.ViewType.Graph || Boolean(item.blackboard) === blackboardEnabled)) {
			cn.push('active');
		};
		if (isReadonly) {
			cn.push('isReadonly');
		};

		return (
			<div 
				className={cn.join(' ')}
				onClick={e => onClick(e, item)}
				onMouseEnter={menuClose}
			>
				<Icon name={item.icon} size={56} />
				<Label text={item.name} />
			</div>
		);
	};

	const Section = (item: any) => (
		<div id={`section-${item.id}`} className="section">
			{item.name ? <div className="name">{item.name}</div> : ''}
			<div className="items">
				{item.children.map((action: any, i: number) => (
					<MenuItemVertical 
						key={i} 
						{...action} 
						icon={action.icon}
						readonly={isReadonly}
						onMouseEnter={e => onMouseEnter(e, action)}
						onClick={e => onClick(e, action)} 
					/>
				))}
			</div>
		</div>
	);

	useImperativeHandle(ref, () => ({
		rebind,
		unbind,
		getItems,
		getIndex: () => n.current,
		setIndex: (i: number) => n.current = i,
		onClick,
		onSwitch,
	}), []);

	return (
		<div>
			<div className="layouts">
				{layouts.map((item: any, i: number) => (
					<Layout key={i} {...item} />
				))}
			</div>
			{sections.map((item: any, i: number) => (
				<Section key={i} index={i} {...item} />
			))}
		</div>
	);

});

export default MenuViewLayout;
