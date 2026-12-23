import React, { forwardRef, useLayoutEffect, useImperativeHandle, useRef, useState } from 'react';
import * as I from 'Interface';
import BlackboardHost from './host';
import { BlackboardState, readBlackboard, writeBlackboard } from './model';
import { getBlackboardPreferenceKey, isBlackboardEnabled } from './layoutPreference';

type BlackboardPatch = Partial<BlackboardState> | ((previous: BlackboardState) => Partial<BlackboardState>);
export type BlackboardHostRef = I.ViewRef & { cancelGesture(): boolean; clearSelection(): void };

// Balance the visible margins of the page, including its native frame padding
// and the scrollbar gutter (when a short viewport requires page scrolling).
export const blackboardHorizontalBounds = (container: HTMLElement) => {
	const page = container.getBoundingClientRect();
	const frame = container.parentElement?.classList.contains('pageFlex') ? getComputedStyle(container.parentElement) : null;
	const leftPadding = Number.parseFloat(frame?.paddingLeft || '0') || 0;
	const rightPadding = Number.parseFloat(frame?.paddingRight || '0') || 0;
	const left = container.clientLeft + leftPadding;
	const right = Math.max(0, page.width - container.clientWidth - container.clientLeft) + rightPadding;
	const margin = Math.max(8, left, right);
	const insetLeft = margin - left;
	const insetRight = margin - right;
	return { left: page.left + container.clientLeft + insetLeft, width: Math.max(0, container.clientWidth - insetLeft - insetRight) };
};

// Rects use viewport coordinates. The page can start below a tab bar or inside a popup.
export const blackboardViewportSize = (container: HTMLElement, node: HTMLElement) => {
	const page = container.getBoundingClientRect();
	const horizontal = blackboardHorizontalBounds(container);
	const rect = node.getBoundingClientRect();
	const previousMargin = Number.parseFloat(node.style.marginLeft) || 0;
	return {
		width: `${horizontal.width}px`,
		height: `${Math.max(160, page.top + container.clientTop + container.clientHeight - rect.top)}px`,
		marginLeft: `${horizontal.left - rect.left + previousMargin}px`,
	};
};

export const expandedBlackboardBounds = (container: HTMLElement, header?: HTMLElement) => {
	const page = container.getBoundingClientRect();
	const horizontal = blackboardHorizontalBounds(container);
	const pageTop = page.top + container.clientTop;
	const top = Math.max(pageTop, header?.getBoundingClientRect().bottom || pageTop);
	return { top, ...horizontal, height: Math.max(0, pageTop + container.clientHeight - top) };
};

const ViewBlackboardContent = forwardRef<I.ViewRef, I.ViewComponent & { preferenceKey: string }>((props, ref) => {
	const { rootId, block, getView, className, isPopup, isInline, preferenceKey } = props;
	const viewClassName = String(className || '').split(' ').filter(name => name !== 'viewGraph').join(' ');
	const nodeRef = useRef<HTMLDivElement>(null);
	const hostRef = useRef<BlackboardHostRef>(null);
	const [ state, setState ] = useState(() => ({ ...readBlackboard(preferenceKey), enabled: true }));
	const [ fullWindow, setFullWindow ] = useState(false);
	const latestState = useRef(state);
	const mounted = useRef(false);
	const isCurrent = () => mounted.current && isBlackboardEnabled(preferenceKey) && preferenceKey === getBlackboardPreferenceKey(rootId, block.id, getView()?.id || '');

	const updateBlackboard = (patch: BlackboardPatch) => {
		if (!isCurrent()) return;
		const previous = latestState.current;
		const next = { ...previous, ...(typeof patch === 'function' ? patch(previous) : patch), enabled: true };
		latestState.current = next;
		setState(next);
		writeBlackboard(preferenceKey, next);
	};

	const resize = () => {
		const node = nodeRef.current;
		if (!node) return;
		const dataview = node.closest<HTMLElement>('.blockDataview .focusable');
		const container = U.Dom.getPageContainer(isPopup);
		if (!dataview || !container || !container.clientWidth || !container.clientHeight) return;
		if (dataview.classList.contains('blackboardExpandedDataview')) {
			const bounds = expandedBlackboardBounds(container, container.querySelector<HTMLElement>('#header'));
			const rect = dataview.getBoundingClientRect();
			const style = dataview.style;
			const left = (Number.parseFloat(style.getPropertyValue('--blackboard-left')) || 0) + bounds.left - rect.left;
			const top = (Number.parseFloat(style.getPropertyValue('--blackboard-top')) || 0) + bounds.top - rect.top;
			let changed = false;
			for (const [ key, value ] of Object.entries({ left, top, width: bounds.width, height: bounds.height })) {
				const property = `--blackboard-${key}`;
				const next = `${Math.round(value)}px`;
				if (style.getPropertyValue(property) !== next) { style.setProperty(property, next); changed = true; }
			};
			if (changed) props.onBlackboardResize?.();
			return;
		};
		if (isInline) return;
		const size = blackboardViewportSize(container, node);
		// A ResizeObserver also sees the resulting size change. Assign only changed values.
		if (node.style.width !== size.width) node.style.width = size.width;
		if (node.style.height !== size.height) node.style.height = size.height;
		if (node.style.marginLeft !== size.marginLeft) node.style.marginLeft = size.marginLeft;
	};

	useLayoutEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	useLayoutEffect(() => {
		const node = nodeRef.current;
		const container = U.Dom.getPageContainer(isPopup);
		if (!node || !container) return;
		if (!isInline) container.scrollTop = 0;
		resize();
		// Observe the viewport and the wrappers preceding the board, including the header,
		// title and filters. Dataview also calls resize after its own control changes.
		const observer = new ResizeObserver(resize);
		observer.observe(container);
		const header = container.querySelector('#header');
		if (header) observer.observe(header);
		for (let item: HTMLElement = node; item && item !== container; item = item.parentElement) {
			if (item !== node) observer.observe(item);
			for (let sibling = item.previousElementSibling; sibling; sibling = sibling.previousElementSibling) observer.observe(sibling);
		};
		window.addEventListener('resize', resize);
		return () => {
			observer.disconnect();
			window.removeEventListener('resize', resize);
		};
	}, [ isInline, isPopup ]);
	useLayoutEffect(() => {
		if (!fullWindow) return;
		const dataview = nodeRef.current?.closest<HTMLElement>('.blockDataview .focusable');
		const container = U.Dom.getScrollContainer(isPopup);
		if (!dataview || !container) return;
		const scrollTop = container.scrollTop;
		dataview.classList.add('blackboardExpandedDataview');
		container.scrollTop = 0;
		resize();
		props.onBlackboardResize?.();
		return () => {
			dataview.classList.remove('blackboardExpandedDataview');
			for (const key of [ 'top', 'left', 'width', 'height' ]) dataview.style.removeProperty(`--blackboard-${key}`);
			container.scrollTop = scrollTop;
			resize();
			props.onBlackboardResize?.();
		};
	}, [ fullWindow, isPopup ]);
	useLayoutEffect(() => resize());

	useLayoutEffect(() => {
		const onEscape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented || S.Menu.isOpen()) return;
			const popup = S.Popup.getLast();
			if (popup && (!isPopup || popup.id !== 'page')) return;
			const target = event.target instanceof HTMLElement ? event.target : null;
			const inBoard = nodeRef.current?.contains(target);
			if (!fullWindow && !inBoard) return;
			if (!hostRef.current?.cancelGesture()) {
				const searchToggle = target?.closest('.blackboardDrawerHead')?.querySelector<HTMLButtonElement>('.blackboardDrawerSearchToggle[aria-expanded="true"]');
				if (searchToggle) { searchToggle.click(); searchToggle.focus(); }
				else if (target instanceof HTMLInputElement && target.value) return;
				else if (fullWindow) setFullWindow(false);
				else hostRef.current?.clearSelection();
			};
			event.preventDefault();
			event.stopImmediatePropagation();
		};
		window.addEventListener('keydown', onEscape, true);
		return () => {
			window.removeEventListener('keydown', onEscape, true);
		};
	}, [ fullWindow, isPopup ]);

	useImperativeHandle(ref, () => ({
		load: () => {
			if (isCurrent()) hostRef.current?.load?.();
		},
		resize,
	}));

	return (
		<div ref={nodeRef} className="wrap blackboardViewport">
			<div className={[ 'viewContent', viewClassName, 'viewBlackboard', 'isBlackboard' ].join(' ')}>
				<BlackboardHost {...props} ref={hostRef} state={state} onStateChange={updateBlackboard}
					fullWindow={fullWindow} onToggleFullWindow={() => { hostRef.current?.cancelGesture(); setFullWindow(value => !value); }} />
			</div>
		</div>
	);
});

const ViewBlackboard = forwardRef<I.ViewRef, I.ViewComponent>((props, ref) => {
	const preferenceKey = getBlackboardPreferenceKey(props.rootId, props.block.id, props.getView()?.id || '');
	return <ViewBlackboardContent key={preferenceKey} {...props} ref={ref} preferenceKey={preferenceKey} />;
});

export default ViewBlackboard;
