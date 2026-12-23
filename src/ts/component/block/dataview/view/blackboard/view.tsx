import React, { forwardRef, useLayoutEffect, useImperativeHandle, useRef, useState } from 'react';
import * as I from 'Interface';
import BlackboardHost from './host';
import { BlackboardState, readBlackboard, writeBlackboard } from './model';
import { getBlackboardPreferenceKey, isBlackboardEnabled } from './layoutPreference';

type BlackboardPatch = Partial<BlackboardState> | ((previous: BlackboardState) => Partial<BlackboardState>);

// Rects use viewport coordinates. The page can start below a tab bar or inside a popup.
export const blackboardViewportSize = (container: HTMLElement, node: HTMLElement) => {
	const page = container.getBoundingClientRect();
	const rect = node.getBoundingClientRect();
	const previousMargin = Number.parseFloat(node.style.marginLeft) || 0;
	return {
		width: `${container.clientWidth}px`,
		height: `${Math.max(0, page.top + container.clientTop + container.clientHeight - rect.top)}px`,
		marginLeft: `${page.left + container.clientLeft - rect.left + previousMargin}px`,
	};
};

const ViewBlackboardContent = forwardRef<I.ViewRef, I.ViewComponent & { preferenceKey: string }>((props, ref) => {
	const { rootId, block, getView, className, isPopup, isInline, preferenceKey } = props;
	const viewClassName = String(className || '').split(' ').filter(name => name !== 'viewGraph').join(' ');
	const nodeRef = useRef<HTMLDivElement>(null);
	const hostRef = useRef<I.ViewRef>(null);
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
		if (!node || isInline) return;
		const container = U.Dom.getPageContainer(isPopup);
		if (!container || !container.clientWidth || !container.clientHeight) return;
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
		if (isInline) return;
		const node = nodeRef.current;
		const container = U.Dom.getPageContainer(isPopup);
		if (!node || !container) return;
		container.scrollTop = 0;
		resize();
		// Observe the viewport and the wrappers preceding the board, including the header,
		// title and filters. Dataview also calls resize after its own control changes.
		const observer = new ResizeObserver(resize);
		observer.observe(container);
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
	useLayoutEffect(() => resize());

	useLayoutEffect(() => {
		if (!fullWindow) return;
		const container = U.Dom.getScrollContainer(isPopup);
		const scrollTop = container?.scrollTop || 0;
		const onEscape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			event.stopImmediatePropagation();
			setFullWindow(false);
		};
		window.addEventListener('keydown', onEscape, true);
		return () => {
			window.removeEventListener('keydown', onEscape, true);
			if (container) container.scrollTop = scrollTop;
		};
	}, [ fullWindow, isPopup ]);

	useImperativeHandle(ref, () => ({
		load: () => {
			if (isCurrent()) hostRef.current?.load?.();
		},
		resize,
	}));

	return (
		<div ref={nodeRef} className="wrap blackboardViewport" style={isInline && fullWindow ? { height: state.height } : undefined}>
			<div className={[ 'viewContent', viewClassName, 'viewBlackboard', 'isBlackboard', fullWindow ? 'blackboardFullWindow' : '' ].join(' ')}>
				<BlackboardHost {...props} ref={hostRef} state={state} onStateChange={updateBlackboard}
					fullWindow={fullWindow} onToggleFullWindow={() => setFullWindow(value => !value)} />
			</div>
		</div>
	);
});

const ViewBlackboard = forwardRef<I.ViewRef, I.ViewComponent>((props, ref) => {
	const preferenceKey = getBlackboardPreferenceKey(props.rootId, props.block.id, props.getView()?.id || '');
	return <ViewBlackboardContent key={preferenceKey} {...props} ref={ref} preferenceKey={preferenceKey} />;
});

export default ViewBlackboard;
