import React, { forwardRef, useEffect, useRef, useImperativeHandle } from 'react';

import { MenuItemVertical } from 'Component';
import * as I from 'Interface';
import { isMultiValueBoardFormat } from 'Lib/boardGrouping';
import { cardColorRelationTypes } from 'Lib/cardColor';

const MenuDataviewGroupEdit = forwardRef<I.MenuRef, I.Menu>((props, ref) => {
	
	const { param, onKeyDown, setActive, close } = props;
	const { data } = param;
	const { rootId, blockId, groupId, getView } = data;
	const view = getView();
	const n = useRef(0);
	const format = S.Record.getRelationByKey(view.groupRelationKey)?.format;
	const isMultiValueGroup = isMultiValueBoardFormat(format);
	const groupStoreId = Dataview.getBoardGroupStoreId(blockId, isMultiValueGroup);
	const group = Dataview.getBoardGroup(rootId, blockId, groupId, isMultiValueGroup);
	const option = cardColorRelationTypes.includes(format) && !Dataview.isEmptyGroup(groupId)
		? Relation.getOptions(group?.value).find(it => !it.isDeleted && !it.isArchived) : null;
	const colorRef = useRef(option?.color);
	const isHiddenRef = useRef(group?.isHidden);

	const keydownHandler = useRef(null);

	const rebind = () => {
		unbind();
		keydownHandler.current = (e: any) => onKeyDown(e);
		U.Dom.addEvent(window, 'keydown', keydownHandler.current);
		window.setTimeout(() => setActive(), 15);
	};

	const unbind = () => {
		if (keydownHandler.current) {
			U.Dom.removeEvent(window, 'keydown', keydownHandler.current);
			keydownHandler.current = null;
		};
	};

	const getSections = () => {
		const colors = U.Menu.getBgColors().filter(it => it.id != 'bgColor-default');
		const name = isHiddenRef.current ? translate('menuDataviewGroupEditShowColumn') : translate('menuDataviewGroupEditHideColumn');
		const icon = isHiddenRef.current ? 'common/eye0' : 'common/eye1';

		const sections = [ { children: [ { id: 'hide', iconParam: { name: icon }, name } ] } ];
		if (option) sections.push({ children: colors });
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

	const onClick = (e: any, item: any) => {
		if (item.isBgColor) {
			if (!option) return;
			colorRef.current = item.value;
		} else
		if (item.id == 'hide') {
			isHiddenRef.current = !isHiddenRef.current;
		};

		save(!!item.isBgColor);
		close();
	};

	const onMouseEnter = (e: any, item: any) => {
		if (!keyboard.isMouseDisabled) {
			setActive(item, false);
		};
	};

	const save = (colorChanged: boolean) => {
		const groups = S.Record.getGroups(rootId, groupStoreId);
		const update: any[] = [];

		groups.forEach((it: any, i: number) => {
			const item = { ...it, groupId: it.id, index: i };
			if (it.id == groupId) {
				if (colorChanged) item.bgColor = colorRef.current;
				item.isHidden = isHiddenRef.current;
			};
			update.push(item);
		});

		S.Record.groupsSet(rootId, groupStoreId, update);
		Dataview.saveGroupOrder(rootId, blockId, view.id, update);

		if (colorChanged && option) {
			if (!view.groupBackgroundColors) Dataview.viewUpdate(rootId, blockId, view.id, { groupBackgroundColors: true });
			U.Object.setOptionColor(option.id, colorRef.current);
		};
	};

	const sections = getSections();

	const Section = (item: any) => (
		<div className="section">
			<div className="items">
				{item.children.map((action: any, i: number) => {
					if (action.isBgColor) {
						action.inner = <div className={`inner isMultiSelect bgColor bgColor-${action.className}`} />;
						action.iconParam = { name: 'color' };
						action.checkbox = action.value == colorRef.current;
					};

					return (
						<MenuItemVertical 
							key={i} 
							{...action} 
							onClick={e => onClick(e, action)}
							onMouseEnter={e => onMouseEnter(e, action)}
						/>
					);
				})}
			</div>
		</div>
	);

	useEffect(() => {
		rebind();

		return () => {
			unbind();
		};
	}, []);

	useImperativeHandle(ref, () => ({
		rebind,
		unbind,
		getItems,
		getIndex: () => n.current,
		setIndex: (i: number) => n.current = i,
		onClick,
	}), []);

	return (
		<>
			{sections.map((item: any, i: number) => (
				<Section key={i} {...item} />
			))}
		</>
	);

});

export default MenuDataviewGroupEdit;
