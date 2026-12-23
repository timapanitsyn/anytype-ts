import React, { forwardRef, useEffect, useRef, useImperativeHandle } from 'react';
import * as I from 'Interface';
import ViewGraph from './graph';
import ViewBlackboard from './blackboard/view';
import { getBlackboardPreferenceKey, useBlackboardLayout } from './blackboard/layoutPreference';

const GraphLayout = forwardRef<I.ViewRef, I.ViewComponent>((props, ref) => {
	const preferenceKey = getBlackboardPreferenceKey(props.rootId, props.block.id, props.getView()?.id || '');
	const blackboard = useBlackboardLayout(preferenceKey);
	const viewRef = useRef<I.ViewRef>(null);
	const previousLayout = useRef(blackboard);

	useImperativeHandle(ref, () => ({
		load: () => viewRef.current?.load?.(),
		resize: () => viewRef.current?.resize?.(),
	}));

	useEffect(() => {
		if (previousLayout.current && !blackboard) viewRef.current?.load?.();
		previousLayout.current = blackboard;
	}, [ blackboard ]);

	return blackboard ? <ViewBlackboard {...props} ref={viewRef} /> : <ViewGraph {...props} ref={viewRef} />;
});

export default GraphLayout;
