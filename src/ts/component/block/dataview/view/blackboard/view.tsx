import React, { forwardRef, useLayoutEffect, useImperativeHandle, useRef, useState } from 'react';
import * as I from 'Interface';
import BlackboardHost from './host';
import { BlackboardState, readBlackboard, writeBlackboard } from './model';
import { getBlackboardPreferenceKey, isBlackboardEnabled } from './layoutPreference';

type BlackboardPatch = Partial<BlackboardState> | ((previous: BlackboardState) => Partial<BlackboardState>);

const ViewBlackboardContent = forwardRef<I.ViewRef, I.ViewComponent & { preferenceKey: string }>((props, ref) => {
	const { rootId, block, getView, className, isPopup, isInline, preferenceKey } = props;
	const viewClassName = String(className || '').split(' ').filter(name => name !== 'viewGraph').join(' ');
	const nodeRef = useRef<HTMLDivElement>(null);
	const hostRef = useRef<I.ViewRef>(null);
	const [ state, setState ] = useState(() => ({ ...readBlackboard(preferenceKey), enabled: true }));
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
		const width = container?.clientWidth || 0;
		const height = container?.clientHeight || 0;
		const top = node.getBoundingClientRect().top;
		U.Dom.css(node, { width: `${width}px`, height: `${Math.max(600, height - top - 2)}px`, marginLeft: '-48px' });
	};

	useLayoutEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);

	useLayoutEffect(() => resize(), [ isInline, isPopup ]);

	useImperativeHandle(ref, () => ({
		load: () => {
			if (isCurrent()) hostRef.current?.load?.();
		},
		resize,
	}));

	return (
		<div ref={nodeRef} className="wrap">
			<div className={[ 'viewContent', viewClassName, 'viewBlackboard', 'isBlackboard' ].join(' ')}>
				<BlackboardHost {...props} ref={hostRef} state={state} onStateChange={updateBlackboard} />
			</div>
		</div>
	);
});

const ViewBlackboard = forwardRef<I.ViewRef, I.ViewComponent>((props, ref) => {
	const preferenceKey = getBlackboardPreferenceKey(props.rootId, props.block.id, props.getView()?.id || '');
	return <ViewBlackboardContent key={preferenceKey} {...props} ref={ref} preferenceKey={preferenceKey} />;
});

export default ViewBlackboard;
