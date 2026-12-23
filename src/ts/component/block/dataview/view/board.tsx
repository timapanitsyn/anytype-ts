import React, { forwardRef, useEffect, useRef, useImperativeHandle, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { arrayMove } from '@dnd-kit/sortable';

import raf from 'raf';
import { StickyScrollbar } from 'Component';
import Empty from '../empty';
import Column from './board/column';
import { BoardScrollSync } from './board/scroll';
import { cardInstanceId, boardSelectionId, getBoardSelection, changeLinks, insertAtEdge, LinkAction } from './board/drag';
import { confirmRemoveGroupValue } from './board/remove';
import { openGroupLinkActionMenu } from './board/groupLinkMenu';
import { canWrite } from './calendar/week';
import { isMultiValueBoardFormat, readBoardPreferences } from 'Lib/boardGrouping';
import { getCardColorOptions, withCardColorKey } from 'Lib/cardColor';
import * as I from 'Interface';

const PADDING = 46;

// How far the pointer must move before a target that "No value" moved under it is taken
const REVEAL_MOVE = 16;

const ViewBoard = forwardRef<I.ViewRef, I.ViewComponent>((props, ref) => {

	const { rootId, block, getView, getTarget, className, onViewSettings, isInline, isPopup, readonly, objectOrderUpdate, getWrapperWidth, isAllowedObject, getSearchIds, getKeys } = props;
	const view = getView();
	const preferredColor = readBoardPreferences(rootId, block.id, view.id).colorRelationKey;
	const colorRelationKey = preferredColor && getCardColorOptions(rootId, block.id, getTarget()?.id).some(it => it.id == preferredColor) ? preferredColor : '';
	const relation = S.Record.getRelationByKey(view.groupRelationKey);
	const isMultiValueGroup = isMultiValueBoardFormat(relation?.format);
	const scrollSync = useMemo(() => isMultiValueGroup ? new BoardScrollSync() : undefined, [ isMultiValueGroup ]);
	const getCardId = (groupId: string, recordId: string) => isMultiValueGroup ? cardInstanceId(groupId, recordId) : recordId;
	const cn = [ 'viewContent', className ];
	const nodeRef = useRef(null);
	const scrollRef = useRef(null);
	const stickyScrollRef = useRef<I.StickyScrollbarRef>(null);
	const isSyncingScroll = useRef(false);
	const hoverId = useRef('');
	const newIndex = useRef(-1);
	const newGroupId = useRef('');
	const frame = useRef(0);
	const cache = useRef({});
	const isDraggingColumn = useRef(false);
	const isDraggingCard = useRef(false);
	const draggedRecord = useRef(null);
	const draggedCardId = useRef('');
	const selectedInstances = useRef<{ groupId: string, recordId: string }[]>([]);
	const pendingObjects = useRef(new Set<string>());
	const active = useRef(true);
	const readonlyRef = useRef(readonly);
	readonlyRef.current = readonly;
	const lastDragPoint = useRef(null);
	const revealTarget = useRef<{ id: string, isTop: boolean, point: { pageX: number, pageY: number } }>(null);
	const revealOnDrag = useRef(false);
	const emptyHiddenForDrag = useRef<boolean>(null);
	const scrollFrame = useRef(0);
	const lastGeometry = useRef('');
	const ox = useRef(0);
	const columnRefs = useRef(new Map());
	const selectedRecordIds = useRef<string[]>([]);
	const [ dummy, setDummy ] = useState(0);

	useEffect(() => {
		active.current = true;
		if (!isMultiValueGroup) resize();
		rebind();

		return () => {
			active.current = false;
			Dataview.releaseBoardGroups(rootId, block.id);
			unbind();
			if (scrollFrame.current) raf.cancel(scrollFrame.current);
			columnRefs.current.clear();
			cache.current = {};
		};
	}, []);

	useEffect(() => {
		// Group discovery and card metadata can render the board repeatedly. Only
		// broadcast an editor-wide resize if the horizontal geometry changed.
		const changed = resize();
		if (changed || !isMultiValueGroup) U.Dom.triggerResizeEditor(isPopup);

		const selection = S.Common.getRef('selectionProvider');
		const ids = selection?.get(I.SelectType.Record) || [];

		if (ids.length) {
			selection?.renderSelection();
		};
	});

	const scrollViewHandlerRef = useRef<(() => void) | null>(null);

	const scrollHorizontalHandlerRef = useRef<(() => void) | null>(null);

	const rebind = () => {
		const scroll = scrollRef.current;

		unbind();

		scrollHorizontalHandlerRef.current = () => onScrollHorizontal();
		if (scroll) {
			U.Dom.addEvent(scroll, 'scroll', scrollHorizontalHandlerRef.current);
		};
		scrollViewHandlerRef.current = onScrollView;
		const pageContainer = U.Dom.getPageContainer(isPopup);
		if (pageContainer) {
			U.Dom.addEvent(pageContainer, 'scroll', scrollViewHandlerRef.current);
		};

		stickyScrollRef.current?.bind(scroll, isSyncingScroll.current);
	};

	const unbind = () => {
		const scroll = scrollRef.current;

		if (scrollHorizontalHandlerRef.current && scroll) {
			U.Dom.removeEvent(scroll, 'scroll', scrollHorizontalHandlerRef.current);
			scrollHorizontalHandlerRef.current = null;
		};
		stickyScrollRef.current?.unbind();
		const pageContainer = U.Dom.getPageContainer(isPopup);
		if (scrollViewHandlerRef.current && pageContainer) {
			U.Dom.removeEvent(pageContainer, 'scroll', scrollViewHandlerRef.current);
			scrollViewHandlerRef.current = null;
		};
	};

	const onScrollHorizontal = () => {
		if (stickyScrollRef.current) {
			isSyncingScroll.current = stickyScrollRef.current.sync(scrollRef.current, isSyncingScroll.current);
		};

		// Columns move with the scroll: measure the drop targets again
		if (isDraggingCard.current) {
			recacheCardOnScroll();
		};
	};

	// Measures the card drop targets at most once a frame while scrolling
	const recacheCardOnScroll = () => {
		if (scrollFrame.current) {
			return;
		};

		scrollFrame.current = raf(() => {
			scrollFrame.current = 0;

			if (!isDraggingCard.current) {
				return;
			};

			moveCardRects();

			// Find the target under the last pointer position on the scrolled layout,
			// so a drop before the next drag event doesn't use a target found before the scroll
			hoverId.current = '';

			if (lastDragPoint.current && draggedRecord.current) {
				onDragMoveCard(lastDragPoint.current, draggedRecord.current);
			};
		});
	};

	// Updates the position of the measured card drop targets, add rows included, and drops the ones
	// that are gone. Cheaper than initCacheCard, which orders every column's records again
	const moveCardRects = () => {
		const node = nodeRef.current;

		for (const id in cache.current) {
			const el = U.Dom.select(`#record-${U.Common.esc(id)}`, node);
			if (!el || !el.offsetWidth) {
				delete(cache.current[id]);
				continue;
			};

			const rect = el.getBoundingClientRect();

			cache.current[id].x = rect.left + window.scrollX;
			cache.current[id].y = rect.top + window.scrollY;
		};
	};

	const load = () => {
		const object = getTarget();
		const view = getView();


		if (!view.groupRelationKey) {
			setDummy(dummy + 1);
		} else {
			Dataview.loadGroupList(rootId, block.id, view.id, object, view, getSearchIds());
		};
	};

	const getGroups = (withHidden: boolean) => {
		const view = getView();
		return view ? Dataview.getGroups(rootId, block.id, view.id, withHidden, isMultiValueGroup) : [];
	};

	// "No value" stays mounted while it has no cards, so its own subscription can tell when it gets some,
	// but it isn't drawn then (GO-7638). During a drag it keeps the state the drag set, so columns don't move
	// under the pointer: a card drag draws it as a drop target, so a value can still be cleared.
	// The board doesn't read this while rendering: the column does, so a flip re-renders that column only.
	// A board re-render would re-render every card and remount a card name that is being edited
	const isGroupHiddenEmpty = (groupId: string): boolean => {
		// Read even while a drag holds the state, so the column keeps observing it
		const isHidden = Dataview.isGroupHiddenEmpty(rootId, block.id, groupId, isMultiValueGroup);

		if (Dataview.isEmptyGroup(groupId) && (emptyHiddenForDrag.current !== null)) {
			return emptyHiddenForDrag.current;
		};

		return isHidden;
	};

	// A column hid or showed itself: the board width follows the drawn columns
	const onColumnHiddenChange = () => {
		resize();
	};

	// Renders the "No value" column only, after the drag hold changed: a board render would render every card
	const renderEmptyColumn = () => {
		const empty = getGroups(false).find(it => Dataview.isEmptyGroup(it.id));

		if (empty) {
			columnRefs.current.get(empty.id)?.forceUpdate();
		};
	};

	// Holds the current state of "No value" until the drag ends. Nothing to hold when the board
	// doesn't draw it at all: a checkbox board has no "No value", and the user can hide it
	const holdEmptyForDrag = () => {
		const empty = getGroups(false).find(it => Dataview.isEmptyGroup(it.id));

		emptyHiddenForDrag.current = empty ? isGroupHiddenEmpty(empty.id) : null;
	};

	// Re-renders only when the held state differs from the live one
	const releaseEmptyForDrag = () => {
		const held = emptyHiddenForDrag.current;

		if (held === null) {
			return;
		};

		emptyHiddenForDrag.current = null;

		if (held !== getGroups(false).some(it => isGroupHiddenEmpty(it.id))) {
			renderEmptyColumn();
		};
	};

	// The columns that are drawn
	const getVisibleGroups = () => {
		return getGroups(false).filter(it => !isGroupHiddenEmpty(it.id));
	};

	const initCacheColumn = () => {
		const groups = getGroups(true);
		const node = nodeRef.current;

		cache.current = {};
		groups.forEach((group: any, i: number) => {
			const el = U.Dom.select(`#column-${group.id}`, node);
			const item = {
				id: group.id,
				index: i,
				x: 0,
				y: 0,
				width: 0,
				height: 0,
			};

			if (el) {
				const rect = el.getBoundingClientRect();

				item.x = rect.left + window.scrollX;
				item.y = rect.top + window.scrollY;
				item.width = el.offsetWidth;
				item.height = el.offsetHeight;
			};

			cache.current[group.id] = item;
		});
	};

	const initCacheCard = () => {
		const groups = getVisibleGroups();
		const node = nodeRef.current;

		cache.current = {};

		groups.forEach((group: any, i: number) => {
			const column = columnRefs.current.get(group.id);
			if (!column) {
				return;
			};

			const items = column.getItems() || [];

			items.push({ id: `${group.id}-add`, isAdd: true });
			items.forEach((item: any, i: number) => {
				const id = item.isAdd ? item.id : getCardId(group.id, item.id);
				const el = U.Dom.select(`#record-${U.Common.esc(id)}`, node);

				// Skip targets that are not drawn yet: their empty rect sits at the origin
				if (!el || !el.offsetWidth) {
					return;
				};

				const rect = el.getBoundingClientRect();
				cache.current[id] = {
					id,
					recordId: item.id,
					groupId: group.id,
					x: rect.left + window.scrollX,
					y: rect.top + window.scrollY,
					width: el.offsetWidth,
					height: el.offsetHeight,
					index: i,
					isAdd: item.isAdd,
				};
			});
		});
	};

	const dragOverHandlerRef = useRef<((e: Event) => void) | null>(null);
	const dragHandlerRef = useRef<((e: Event) => void) | null>(null);
	const dragEndHandlerRef = useRef<((e: Event) => void) | null>(null);

	const onDragStartCommon = (e: any, target: HTMLElement) => {
		e.stopPropagation();

		const selection = S.Common.getRef('selectionProvider');
		const node = nodeRef.current;
		const viewEl = U.Dom.select('.viewContent', node);
		const clone = target.cloneNode(true) as HTMLElement;
		const columnsEl = U.Dom.select('#columns', node);
		const columnsRect = columnsEl?.getBoundingClientRect();

		ox.current = (columnsRect?.left ?? 0) + window.scrollX;

		// Every drag starts with no target: a target left from the previous drag must not be dropped on
		hoverId.current = '';
		newGroupId.current = '';
		newIndex.current = -1;
		lastDragPoint.current = null;
		revealTarget.current = null;
		revealOnDrag.current = false;

		U.Dom.addClass(target, 'isDragging');
		clone.id = '';
		U.Dom.addClass(clone, 'isClone');
		U.Dom.css(clone, { zIndex: '10000', position: 'fixed', left: '-10000px', top: '-10000px' });
		viewEl?.appendChild(clone);

		if (dragOverHandlerRef.current) {
			U.Dom.removeEvent(document, 'dragover', dragOverHandlerRef.current);
		};
		dragOverHandlerRef.current = (e: Event) => e.preventDefault();
		U.Dom.addEvent(document, 'dragover', dragOverHandlerRef.current);

		if (dragHandlerRef.current) {
			U.Dom.removeEvent(window, 'drag', dragHandlerRef.current);
		};
		if (dragEndHandlerRef.current) {
			U.Dom.removeEvent(window, 'dragend', dragEndHandlerRef.current);
		};

		U.Dom.addClass(document.body, 'grab');

		e.dataTransfer.setDragImage(clone, 0, 0);

		keyboard.setDragging(true);
		keyboard.disableSelection(true);
		keyboard.disableCommonDrop(true);

		selection.clear();
	};

	const onDragEndCommon = (e: any) => {
		e.preventDefault();

		const node = nodeRef.current;

		U.Dom.removeClass(document.body, 'grab');

		if (dragHandlerRef.current) {
			U.Dom.removeEvent(window, 'drag', dragHandlerRef.current);
			dragHandlerRef.current = null;
		};
		if (dragEndHandlerRef.current) {
			U.Dom.removeEvent(window, 'dragend', dragEndHandlerRef.current);
			dragEndHandlerRef.current = null;
		};

		U.Dom.selectAll('.isClone', node).forEach(el => el.remove());
		U.Dom.selectAll('.isDragging', node).forEach(el => U.Dom.removeClass(el, 'isDragging'));
		U.Dom.selectAll('.isOver', node).forEach(el => {
			U.Dom.removeClass(el, 'isOver');
			U.Dom.removeClass(el, 'left');
			U.Dom.removeClass(el, 'right');
			U.Dom.removeClass(el, 'top');
			U.Dom.removeClass(el, 'bottom');
		});

		keyboard.disableSelection(false);
		keyboard.disableCommonDrop(false);
		keyboard.setDragging(false);

		if (frame.current) {
			raf.cancel(frame.current);
			frame.current = 0;
		};
	};

	// Chromium can send a last drag event at (0, 0), for example when the drag is cancelled. It means no target:
	// hit-testing it would pick whatever sits near the page origin, which a hidden "No value" column can make a card
	const isEndOfDragEvent = (e: any): boolean => {
		return !e.clientX && !e.clientY;
	};

	const onDragStartColumn = (e: any, groupId: string) => {
		if (readonly) {
			e.preventDefault();
			e.stopPropagation();
			return;
		};

		const node = nodeRef.current;
		const columnEl = U.Dom.select(`#column-${groupId}`, node);

		if (!columnEl) {
			return;
		};

		onDragStartCommon(e, columnEl);
		holdEmptyForDrag();
		initCacheColumn();
		isDraggingColumn.current = true;

		dragHandlerRef.current = (e: Event) => onDragMoveColumn(e, groupId);
		dragEndHandlerRef.current = (e: Event) => onDragEndColumn(e, groupId);
		U.Dom.addEvents(window, [
			['drag', dragHandlerRef.current],
			['dragend', dragEndHandlerRef.current],
		]);
	};

	const onDragMoveColumn = (e: any, groupId: any) => {
		const node = nodeRef.current;
		const current = cache.current[groupId];
		const groups = getVisibleGroups();

		if (!current) {
			return;
		};

		let isLeft = false;

		hoverId.current = '';

		if (isEndOfDragEvent(e)) {
			return;
		};

		for (const group of groups) {
			const rect = cache.current[group.id];

			// Skip columns that were not drawn when measured: their empty rect sits at the origin
			if (!rect || !rect.width || (group.id == groupId)) {
				continue;
			};

			if (rect && cache.current[groupId] && U.Common.rectsCollide({ x: e.pageX, y: e.pageY, width: current.width, height: current.height }, rect)) {
				isLeft = e.pageX <= rect.x + rect.width / 2;
				hoverId.current = group.id;

				newIndex.current = rect.index;

				if (isLeft && (rect.index > current.index)) {
					newIndex.current--;
				};

				if (!isLeft && (rect.index < current.index)) {
					newIndex.current++;
				};
				break;
			};
		};

		if (frame.current) {
			raf.cancel(frame.current);
			frame.current = 0;
		};

		frame.current = raf(() => {
			U.Dom.selectAll('.isOver', node).forEach(el => {
				U.Dom.removeClass(el, 'isOver');
				U.Dom.removeClass(el, 'left');
				U.Dom.removeClass(el, 'right');
			});

			if (hoverId.current) {
				const hoverEl = U.Dom.select(`#column-${hoverId.current}`, node);
				if (hoverEl) {
					U.Dom.addClass(hoverEl, 'isOver');
					U.Dom.addClass(hoverEl, isLeft ? 'left' : 'right');
				};
			};
		});
	};

	const onDragEndColumn = (e: any, groupId: string) => {
		if (hoverId.current) {
			const view = getView();
			const update: any[] = [];
			const current = cache.current[groupId];
			const list = getGroups(true);
			const isDrawn = (it: any) => !it.isHidden && !isGroupHiddenEmpty(it.id);
			const getDrawnIds = (groups: any[]) => groups.filter(isDrawn).map(it => it.id).join(' ');

			// Hidden columns, "No value" included, keep their saved indexes (GO-7638)
			const groups = Dataview.moveGroup(list, current.index, newIndex.current, isDrawn);

			// A drop next to a hidden column can leave the drawn columns as they were: keep the saved order then
			if (getDrawnIds(list) != getDrawnIds(groups)) {
				S.Record.groupsSet(rootId, Dataview.getBoardGroupStoreId(block.id, isMultiValueGroup), groups);

				groups.forEach((it: any, i: number) => {
					update.push({ ...it, groupId: it.id, index: i });
				});

				Dataview.saveGroupOrder(rootId, block.id, view.id, update);
			};
		};

		cache.current = {};
		isDraggingColumn.current = false;
		releaseEmptyForDrag();
		onDragEndCommon(e);
		resize();
	};

	const onDragStartCard = (e: any, groupId: any, record: any) => {
		if (readonly) {
			e.preventDefault();
			e.stopPropagation();
			return;
		};
		
		const selection = S.Common.getRef('selectionProvider');
		const instance = boardSelectionId(block.id, groupId, record.id);
		const instances: string[] = selection?.getRecordInstances?.() || [];
		const selected = instances.includes(instance) ? instances.map(getBoardSelection).filter(it => it?.blockId == block.id) : [];
		const selectedIds = isInline ? selected.map(it => it.recordId) : (selection?.get(I.SelectType.Record) || []);
		if (isMultiValueGroup) {
			// If two representations of one object were selected, the dragged representation takes priority.
			const unique = new Map<string, ReturnType<typeof getBoardSelection>>(selected.map(it => [ it.recordId, it ]));
			unique.set(record.id, { blockId: block.id, groupId, recordId: record.id });
			selectedInstances.current = Array.from(unique.values());
		};
		draggedCardId.current = getCardId(groupId, record.id);

		// Store selected record IDs before they get cleared in onDragStartCommon
		// Include the dragged record if it's not already in the selection
		if (selectedIds.length > 0 && selectedIds.includes(record.id)) {
			selectedRecordIds.current = selectedIds;
		} else {
			selectedRecordIds.current = [record.id];
		};

		onDragStartCommon(e, e.currentTarget as HTMLElement);
		holdEmptyForDrag();
		initCacheCard();

		isDraggingCard.current = true;
		draggedRecord.current = record;

		// Draw "No value" as a drop target for the whole drag. With no cards its only target is the add row,
		// which exists only when objects can be created here. The first drag event draws it: it knows where
		// the pointer is, and changing the layout inside dragstart can cancel the drag
		revealOnDrag.current = isAllowedObject() && (emptyHiddenForDrag.current === true);

		dragHandlerRef.current = (e: Event) => onDragMoveCard(e, record);
		dragEndHandlerRef.current = (e: Event) => onDragEndCard(e, record);
		U.Dom.addEvents(window, [
			['drag', dragHandlerRef.current],
			['dragend', dragEndHandlerRef.current],
		]);
	};

	// Draws "No value" for a card drag, then measures the targets again. Drawing it moves the columns under a pointer
	// that may not have moved: a target the move put under the pointer isn't taken until it moves on, see onDragMoveCard
	const revealEmptyForDrag = (point: any, record: any) => {
		const size = cache.current[draggedCardId.current];
		const rects = cache.current;

		emptyHiddenForDrag.current = false;

		// Render it now, so the measuring below sees it drawn
		flushSync(() => renderEmptyColumn());
		initCacheCard();

		if (!size) {
			return;
		};

		const before = getCardTarget(rects, point, draggedCardId.current, size);
		const after = getCardTarget(cache.current, point, draggedCardId.current, size);

		if (after && (after.id != before?.id)) {
			revealTarget.current = { id: after.id, isTop: isCardTargetTop(after, point), point: { pageX: point.pageX, pageY: point.pageY } };
		};
	};

	// Whether a card goes above the target under the pointer: always for an add row
	const isCardTargetTop = (target: any, point: any): boolean => {
		return target.isAdd || (point.pageY <= target.y + target.height / 2);
	};

	// The card drop target under the pointer in a set of measured targets
	const getCardTarget = (rects: any, e: any, recordId: string, current: any): any => {
		for (const i in rects) {
			const rect = rects[i];
			if (!rect || (rect.id == recordId)) {
				continue;
			};

			if (U.Common.rectsCollide({ x: e.pageX, y: e.pageY, width: current.width, height: current.height + 8 }, rect)) {
				return rect;
			};
		};

		return null;
	};

	const onDragMoveCard = (e: any, record: any) => {
		const node = nodeRef.current;

		if (!cache.current[draggedCardId.current]) {
			return;
		};

		let isTop = false;

		hoverId.current = '';

		if (isEndOfDragEvent(e)) {
			lastDragPoint.current = null;
			return;
		};

		lastDragPoint.current = { pageX: e.pageX, pageY: e.pageY, clientX: e.clientX, clientY: e.clientY };

		if (revealOnDrag.current) {
			revealOnDrag.current = false;
			revealEmptyForDrag(e, record);
		};

		const current = cache.current[draggedCardId.current];
		if (!current) {
			return;
		};

		const target = getCardTarget(cache.current, e, draggedCardId.current, current);

		if (target) {
			isTop = isCardTargetTop(target, e);

			hoverId.current = target.id;
			newGroupId.current = target.groupId;
			newIndex.current = isTop ? target.index : target.index + 1;
		};

		// A target that drawing "No value" moved under the pointer isn't taken until the pointer moves on: leaves it,
		// crosses its middle or moves REVEAL_MOVE away from where it was then, so picking a card up and letting go
		// doesn't move it into another column
		const reveal = revealTarget.current;

		if (reveal) {
			const isMoved = (Math.abs(e.pageX - reveal.point.pageX) > REVEAL_MOVE) || (Math.abs(e.pageY - reveal.point.pageY) > REVEAL_MOVE);

			if (!isMoved && (hoverId.current == reveal.id) && (isTop == reveal.isTop)) {
				hoverId.current = '';
			} else {
				revealTarget.current = null;
			};
		};

		if (frame.current) {
			raf.cancel(frame.current);
			frame.current = 0;
		};

		frame.current = raf(() => {
			U.Dom.selectAll('.isOver', node).forEach(el => {
				U.Dom.removeClass(el, 'isOver');
				U.Dom.removeClass(el, 'top');
				U.Dom.removeClass(el, 'bottom');
			});

			if (hoverId.current) {
				const hoverEl = U.Dom.select(`#record-${U.Common.esc(hoverId.current)}`, node);
				if (hoverEl) {
					U.Dom.addClass(hoverEl, 'isOver');
					U.Dom.addClass(hoverEl, isTop ? 'top' : 'bottom');
				};
			};
		});
	};

	const onDragEndCard = (e: any, record: any) => {
		const current = cache.current[draggedCardId.current];
		const target = cache.current[hoverId.current];
		const before = target && newIndex.current == target.index;
		const orderedIds = selectedInstances.current;
		selectedInstances.current = [];

		// Hide "No value" again if it has no cards after the drop. The drop below runs first:
		// the re-render comes after this handler, so a card dropped into "No value" keeps it drawn
		releaseEmptyForDrag();

		isDraggingCard.current = false;
		draggedRecord.current = null;
		revealOnDrag.current = false;

		// Clean up even when the dragged card is gone from the measured targets,
		// or selection and drop stay disabled
		onDragEndCommon(e);
		cache.current = {};

		if (!current) {
			selectedRecordIds.current = [];
			return;
		};

		if (
			!hoverId.current ||
			!current.groupId ||
			!newGroupId.current ||
			((current.index == newIndex.current) && (current.groupId == newGroupId.current))
		) {
			selectedRecordIds.current = [];
			return;
		};

		if (isMultiValueGroup) {
			selectedRecordIds.current = [];
			onMultiValueDrop(current, target, before, orderedIds);
			return;
		};

		const view = getView();
		const oldSubId = Dataview.getBoardSubId(rootId, block.id, current.groupId, isMultiValueGroup);
		const newSubId = Dataview.getBoardSubId(rootId, block.id, newGroupId.current, isMultiValueGroup);
		const newGroup = Dataview.getBoardGroup(rootId, block.id, newGroupId.current, isMultiValueGroup);
		const change = current.groupId != newGroupId.current;

		let records: any[] = [];
		let orders: any[] = [];

		const recordsBySourceGroup = new Map<string, string[]>();
		const allGroupIds = getGroups(true).map((g: any) => g.id);

		selectedRecordIds.current.forEach(id => {
			// Find which group this record belongs to by checking each group
			for (const groupId of allGroupIds) {
				const groupSubId = Dataview.getBoardSubId(rootId, block.id, groupId, isMultiValueGroup);
				const groupRecordIds = S.Record.getRecordIds(groupSubId, '');
				if (groupRecordIds.includes(id)) {
					if (!recordsBySourceGroup.has(groupId)) {
						recordsBySourceGroup.set(groupId, []);
					}
					recordsBySourceGroup.get(groupId).push(id);
					break;
				};
			};
		});

		// Ensure the dragged record is included (in case it wasn't in selection)
		if (!selectedRecordIds.current.includes(record.id)) {
			if (!recordsBySourceGroup.has(current.groupId)) {
				recordsBySourceGroup.set(current.groupId, []);
			}
			const groupRecords = recordsBySourceGroup.get(current.groupId);
			if (!groupRecords.includes(record.id)) {
				groupRecords.push(record.id);
			};
		};

		if (change) {
			// Move all selected records to the new group
			const allRecordIds: string[] = [];
			const recordDetails: any[] = [];
			const targetIndex = newIndex.current;

			// Process each source group
			recordsBySourceGroup.forEach((ids, sourceGroupId) => {
				if (sourceGroupId === newGroupId.current) {
					// Records already in target group, don't move them
					return;
				};

				const sourceSubId = Dataview.getBoardSubId(rootId, block.id, sourceGroupId, isMultiValueGroup);

				ids.forEach((id, idx) => {
					const relations = view.relations;
					const r = S.Detail.get(sourceSubId, id, relations.map(it => it.relationKey));

					S.Detail.update(newSubId, { id, details: r }, true);
					S.Detail.delete(sourceSubId, id, Object.keys(r));
					S.Record.recordDelete(sourceSubId, '', id);
					// Add at targetIndex to maintain order
					S.Record.recordAdd(newSubId, '', id, targetIndex + idx);

					recordDetails.push(r);
					allRecordIds.push(id);
				});

				// Update order for this source group
				orders.push({
					viewId: view.id,
					groupId: sourceGroupId,
					objectIds: S.Record.getRecordIds(sourceSubId, '')
				});
			});

			// Update order for target group
			orders.push({
				viewId: view.id,
				groupId: newGroupId.current,
				objectIds: S.Record.getRecordIds(newSubId, '')
			});

			if (allRecordIds.length > 0) {
				C.ObjectListSetDetails(allRecordIds, [ { key: view.groupRelationKey, value: newGroup.value } ], () => {
					objectOrderUpdate(orders, allRecordIds);
				});
			};
		} else {
			// Moving within the same group - only move the dragged record for simplicity
			if (current.index + 1 == newIndex.current) {
				selectedRecordIds.current = [];
				return;
			};

			if (newIndex.current > current.index) {
				newIndex.current -= 1;
			};

			records = arrayMove(S.Record.getRecordIds(oldSubId, ''), current.index, newIndex.current);
			orders = [ { viewId: view.id, groupId: current.groupId, objectIds: records } ];

			objectOrderUpdate(orders, records, () => S.Record.recordsSet(oldSubId, '', records));
		};

		selectedRecordIds.current = [];
	};

	const notify = (key: string) => Preview.toastShow({ text: translate(key) });

	const getLink = (groupId: string): string => {
		const group = Dataview.getBoardGroup(rootId, block.id, groupId, isMultiValueGroup);
		return Relation.getArrayValue(group?.value)[0] || '';
	};

	const getLinkRecord = (groupId: string, recordId: string) => {
		return S.Detail.get(getSubId(groupId), recordId, getKeys(getView().id));
	};

	const canOrder = (groupId: string) => {
		return !!columnRefs.current.get(groupId)?.isComplete();
	};

	const commitLinks = (recordId: string, key: string, values: string[], callback?: (success: boolean) => void) => {
		pendingObjects.current.add(recordId);
		C.ObjectListSetDetails([ recordId ], [ { key, value: values } ], message => {
			pendingObjects.current.delete(recordId);
			if (message.error.code) {
				notify('blockDataviewBoardDropFailed');
			};
			callback?.(!message.error.code);
		});
	};

	const onRemoveCard = (groupId: string, record: any, element: HTMLElement) => {
		const view = getView();
		const key = view.groupRelationKey;
		const relation = S.Record.getRelationByKey(key);
		const value = getLink(groupId);
		if (!relation || !value) return;
		const linked = relation.format == I.RelationType.Object ?
			Dataview.getBoardGroupObject(rootId, block.id, groupId, getSubId(groupId)) : S.Record.getOption(value);
		const valueName = linked && !linked._empty_ ? (relation.format == I.RelationType.Object ? U.Object.name(linked) : linked.name) : '';
		const readValues = () => {
			const live = getView();
			const liveRelation = S.Record.getRelationByKey(key);
			if (!active.current || live?.id != view.id || live.groupRelationKey != key || !isMultiValueBoardFormat(liveRelation?.format) ||
				pendingObjects.current.has(record.id)) return null;
			const current = getLinkRecord(groupId, record.id);
			return canWrite(readonlyRef.current, liveRelation, current) ? Relation.getArrayValue(current[key]) : null;
		};
		confirmRemoveGroupValue(value, valueName, relation.name || key, readValues, next => commitLinks(record.id, key, next), element);
	};

	const onMultiValueDrop = (current: any, target: any, before: boolean, selected: { groupId: string, recordId: string }[]) => {
		if (!target || readonly) return;
		const view = getView();
		const key = view.groupRelationKey;
		const relation = S.Record.getRelationByKey(key);
		if (!isMultiValueBoardFormat(relation?.format)) return;
		const targetGroupId = target.groupId;
		const targetLink = getLink(targetGroupId);
		const anchor = target.isAdd ? '' : target.recordId;
		const sorted = Dataview.getFilteredSorts(view.sorts).length > 0;
		const changing = current.groupId != targetGroupId;
		const instances = changing ? selected : selected.filter(it => it.recordId == current.recordId);
		if (!instances.length || (!changing && sorted)) return;

		const snapshots = instances.map(it => ({ ...it, source: getLink(it.groupId), values: Relation.getArrayValue(getLinkRecord(it.groupId, it.recordId)[key]).slice() }));
		const valid = (action: LinkAction) => {
			const liveRelation = S.Record.getRelationByKey(key);
			if (!isMultiValueBoardFormat(liveRelation?.format) || liveRelation.format != relation.format) return false;
			if (changing && targetLink && liveRelation.format == I.RelationType.MultiSelect) {
				const option = S.Record.getOption(targetLink);
				if (!option || option.isArchived || option.isDeleted) return false;
			};
			return snapshots.every(it => {
				const record = getLinkRecord(it.groupId, it.recordId);
				return !pendingObjects.current.has(it.recordId) && canWrite(readonlyRef.current, liveRelation, record) &&
					changeLinks(it.values, it.source, targetLink, action, liveRelation.maxCount) !== null;
			});
		};

		const commit = (action: LinkAction) => {
			const live = getView();
			if (!active.current || live.id != view.id || live.groupRelationKey != key || !valid(action) || !getGroups(false).some(it => it.id == targetGroupId)) {
				notify('blockDataviewBoardDropConflict');
				return;
			};
			const changed = snapshots.some(it => {
				const values = Relation.getArrayValue(getLinkRecord(it.groupId, it.recordId)[key]);
				return values.length != it.values.length || values.some(value => !it.values.includes(value));
			});
			if (changed) {
				notify('blockDataviewBoardDropConflict');
				return;
			};
			const ids = snapshots.map(it => it.recordId);
			const sortedNow = Dataview.getFilteredSorts(live.sorts).length > 0;
			const order = sortedNow ? null : insertAtEdge(columnRefs.current.get(targetGroupId)?.getItems().map(it => it.id) || [], ids, anchor, before);
			if (!sortedNow && (!order || !canOrder(targetGroupId) || snapshots.some(it => !canOrder(it.groupId)))) {
				notify('blockDataviewBoardDropIncomplete');
				return;
			};
			const saveOrder = (successes: string[]) => {
				if (order && successes.length == ids.length && active.current && getView().id == view.id) {
					objectOrderUpdate([ { viewId: view.id, groupId: targetGroupId, objectIds: order } ], order);
				};
			};
			if (!changing) {
				saveOrder(ids);
				return;
			};
			let remaining = snapshots.length;
			const successes: string[] = [];
			snapshots.forEach(it => {
				const next = changeLinks(it.values, it.source, targetLink, action, S.Record.getRelationByKey(key).maxCount);
				const done = (success: boolean) => {
					if (success) successes.push(it.recordId);
					if (!--remaining) saveOrder(successes);
				};
				if (next.length == it.values.length && next.every(value => it.values.includes(value))) {
					done(true);
				} else {
					commitLinks(it.recordId, key, next, done);
				};
			});
		};

		if (!changing || relation.maxCount == 1 || !targetLink || snapshots.every(it => !it.source)) {
			commit('move');
			return;
		};
		const el = U.Dom.select(`#record-${U.Common.esc(target.id)}`, nodeRef.current);
		if (!el) return;
		openGroupLinkActionMenu(el, before, valid, commit);
	};

	const onScrollView = () => {
		const node = nodeRef.current;

		if (isDraggingColumn.current) {
			getVisibleGroups().forEach((group: any, i: number) => {
				const rect = cache.current[group.id];
				if (!rect) {
					return;
				};

				const el = U.Dom.select(`#column-${group.id}`, node);
				if (!el) {
					return;
				};

				const elRect = el.getBoundingClientRect();
				rect.x = elRect.left + window.scrollX;
				rect.y = elRect.top + window.scrollY;
			});
		} else
		if (isDraggingCard.current) {
			// Move the measured targets with the scroll, add rows included
			recacheCardOnScroll();
		};
	};

	const getSubId = (id: string): string => {
		return Dataview.getBoardSubId(rootId, block.id, id, isMultiValueGroup);
	};

	const resize = () => {
		const parent = S.Block.getParentLeaf(rootId, block.id);
		const node = nodeRef.current;
		const scroll = scrollRef.current;
		const viewEl = U.Dom.select('.viewContent', node);
		if (!scroll || !viewEl) {
			lastGeometry.current = '';
			return false;
		};
		const container = U.Dom.getPageContainer(isPopup);
		const cw = container?.clientWidth ?? 0;
		const size = J.Size.dataview.board;
		const groups = getVisibleGroups();
		const groupWidth = groups.length * (size.card + size.margin) - size.margin;
		const width = isMultiValueGroup ? Math.max(0, groupWidth) : groupWidth;
		const inlineLayout = isInline && parent && (parent.isPage() || parent.isLayoutDiv());
		const wrapper = inlineLayout ? U.Dom.select('#editorWrapper', container) : null;
		const ww = inlineLayout ? (getWrapperWidth ? getWrapperWidth() : U.Dom.contentWidth(wrapper)) : 0;
		if (isMultiValueGroup) {
			const geometry = JSON.stringify([ isInline, !!inlineLayout, cw, ww, width ]);
			if (lastGeometry.current === geometry) return false;
			lastGeometry.current = geometry;
		} else {
			lastGeometry.current = '';
		};

		if (!isInline) {
			const mw = cw - PADDING * 2;
			const margin = (cw - mw) / 2;
			const vw = Math.max(mw, width) + (width > mw ? PADDING : 0);
			const pr = width > mw ? PADDING : 0;

			if (scroll) {
				U.Dom.css(scroll, { width: `${cw - 4}px`, marginLeft: `${-margin - 2}px`, paddingLeft: `${margin}px` });
			};
			if (viewEl) {
				U.Dom.css(viewEl, { width: `${vw}px`, paddingRight: `${pr}px` });
			};

			stickyScrollRef.current?.resize({
				width: mw,
				left: margin,
				paddingLeft: margin,
				display: vw <= mw ? 'none' : '',
				trackWidth: vw,
			});
		} else
		if (inlineLayout) {
			const margin = Math.max(0, (cw - ww) / 2);
			const vw = width + margin + 2;

			if (scroll) {
				U.Dom.css(scroll, { width: `${cw}px`, marginLeft: `${-margin}px`, paddingLeft: `${margin}px` });
			};
			if (viewEl) {
				U.Dom.css(viewEl, { width: `${vw}px` });
			};

			// Use the browser's actual overflow. The main viewport has page-side
			// padding that the inline sticky viewport does not have.
			const overflow = isMultiValueGroup ? Math.max(0, scroll.scrollWidth - scroll.clientWidth) : vw + margin - cw;
			stickyScrollRef.current?.resize({
				width: ww,
				left: 0,
				paddingLeft: 0,
				display: overflow > 0 ? '' : 'none',
				trackWidth: isMultiValueGroup ? ww + overflow : vw,
			});
		} else {
			stickyScrollRef.current?.resize({ display: 'none' });
		};
		if (isMultiValueGroup) onScrollHorizontal();
		return true;
	};

	if (!relation) {
		return (
			<Empty
				{...props}
				title={translate('blockDataviewBoardRelationDeletedTitle')}
				description={translate('blockDataviewBoardRelationDeletedDescription')}
				button={translate('blockDataviewBoardOpenViewMenu')}
				className="withHead"
				onClick={onViewSettings}
			/>
		);
	};

	const groups = getGroups(false);

	useImperativeHandle(ref, () => ({
		load,
		resize,
	}));

	return (
		<div
			ref={nodeRef}
			className="wrap"
		>
			<div id="scrollWrap" className="scrollWrap">
				<div ref={scrollRef} id="scroll" className="scroll">
					<div className={cn.join(' ')}>
						<div id="columns" className="columns">
							{groups.map((group: any, i: number) => (
								<Column
									key={`board-column-${view.groupRelationKey}-${group.id}`}
									ref={ref => columnRefs.current.set(group.id, ref)}
									{...props}
									{...group}
									colorRelationKey={colorRelationKey}
									getKeys={id => withCardColorKey(getKeys(id), colorRelationKey)}
									isHiddenEmpty={() => isGroupHiddenEmpty(group.id)}
									onHiddenChange={onColumnHiddenChange}
									onDragStartColumn={onDragStartColumn}
									onDragStartCard={onDragStartCard}
									onRemoveCard={onRemoveCard}
									getSubId={() => getSubId(group.id)}
								/>
							))}
						</div>
					</div>
				</div>
			</div>
			<StickyScrollbar ref={stickyScrollRef} scrollSync={scrollSync} />
		</div>
	);	

});

export default ViewBoard;
