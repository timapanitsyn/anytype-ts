import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Icon } from 'Component';
import * as I from 'Interface';
import BlackboardDrawer, { blackboardObjectDragType } from './drawer';
import { BlackboardPoint, BlackboardState, MAX_HEIGHT, MIN_HEIGHT, availablePoint, clampHeight, getBlackboardQuery } from './model';

interface Props extends I.ViewComponent {
	state: BlackboardState;
	onStateChange: (patch: Partial<BlackboardState>) => void;
};

const BlackboardHost = forwardRef<I.ViewRef, Props>((props, ref) => {
	const { state, onStateChange, isInline } = props;
	const hostRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLDivElement>(null);
	const stageRef = useRef<HTMLDivElement>(null);
	const markers = useRef(new Map<string, HTMLDivElement>());
	const locationTimer = useRef(0);
	const locatedId = useRef('');
	const resizeStart = useRef<{ y: number; height: number }>(null);
	const activeSubId = useRef('');
	const querySignature = useRef('');
	const pendingSubs = useRef(new Set<string>());
	const [ subId, setSubId ] = useState('');
	const records = subId ? S.Record.getRecords(subId, J.Relation.default) : [];
	const objects = new Map(records.map(record => [ record.id, record ]));
	const placedIds = Object.keys(state.positions);
	const extent = Object.values(state.positions).reduce((size, point) => ({
		width: Math.max(size.width, point.x + 96), height: Math.max(size.height, point.y + 96),
	}), { width: 0, height: 0 });

	const stopSubscription = () => {
		const id = activeSubId.current;
		activeSubId.current = '';
		if (id && !pendingSubs.current.has(id)) {
			U.Subscription.destroyList([ id ], true);
		};
	};

	const load = () => {
		const query = getBlackboardQuery(props);
		const signature = JSON.stringify(query);
		if (activeSubId.current && querySignature.current === signature) return;
		stopSubscription();
		setSubId('');
		if (!query) {
			return;
		};
		querySignature.current = signature;

		// Use a new subscription for each request so late responses from old
		// filters cannot replace the records of the current view.
		const id = `blackboard-${crypto.randomUUID()}`;
		activeSubId.current = id;
		pendingSubs.current.add(id);
		U.Subscription.subscribe({ ...query, subId: id }, message => {
			pendingSubs.current.delete(id);
			if (activeSubId.current != id || message.error.code) {
				U.Subscription.destroyList([ id ], true);
				if (activeSubId.current == id) activeSubId.current = '';
				return;
			};
			setSubId(id);
		});
	};

	const clearLocation = () => {
		window.clearTimeout(locationTimer.current);
		markers.current.get(locatedId.current)?.classList.remove('isLocated');
		locatedId.current = '';
	};

	const onLocate = (id: string) => {
		clearLocation();
		const marker = markers.current.get(id);
		if (!marker) {
			return;
		};
		locatedId.current = id;
		marker.classList.add('isLocated');
		const canvas = canvasRef.current;
		const point = state.positions[id];
		if (canvas && point) {
			canvas.scrollTo({ left: Math.max(0, point.x - canvas.clientWidth / 2), top: Math.max(0, point.y - canvas.clientHeight / 2) });
		};
		marker.focus({ preventScroll: true });
		locationTimer.current = window.setTimeout(clearLocation, 1800);
	};

	const place = (id: string, point: BlackboardPoint) => {
		if (!objects.has(id) || state.positions[id]) {
			return;
		};
		onStateChange({ positions: { ...state.positions, [id]: point } });
	};

	const onPlace = (id: string) => {
		const canvas = canvasRef.current;
		if (!canvas) return;
		const left = Math.min(320, Math.max(32, canvas.clientWidth - 64));
		const columns = Math.max(1, Math.floor((canvas.clientWidth - left - 32) / 32));
		place(id, availablePoint(state.positions, { x: canvas.scrollLeft + left, y: canvas.scrollTop + 64 }, columns));
	};

	const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
		const id = event.dataTransfer.getData(blackboardObjectDragType);
		if (!id) {
			return;
		};
		event.preventDefault();
		event.stopPropagation();
		const rect = stageRef.current?.getBoundingClientRect();
		if (!rect) return;
		place(id, availablePoint(state.positions, { x: event.clientX - rect.left, y: event.clientY - rect.top }, 1));
	};

	const remove = (id: string) => {
		const positions = { ...state.positions };
		delete positions[id];
		onStateChange({ positions });
	};

	const onResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
		if (event.button !== 0 || !hostRef.current) return;
		event.preventDefault();
		event.stopPropagation();
		resizeStart.current = { y: event.clientY, height: hostRef.current.offsetHeight };
		event.currentTarget.setPointerCapture(event.pointerId);
	};

	const onResizeMove = (event: React.PointerEvent<HTMLButtonElement>) => {
		const start = resizeStart.current;
		if (!start || !hostRef.current) return;
		event.stopPropagation();
		// Let the browser resize the viewport without rerendering drawer rows.
		hostRef.current.style.height = `${clampHeight(start.height + event.clientY - start.y)}px`;
	};

	const onResizeEnd = () => {
		if (!resizeStart.current || !hostRef.current) return;
		resizeStart.current = null;
		onStateChange({ height: clampHeight(hostRef.current.offsetHeight) });
	};

	useImperativeHandle(ref, () => ({ load }));
	useEffect(() => {
		load();
		return () => {
			stopSubscription();
			clearLocation();
		};
	}, []);

	return (
		<div ref={hostRef} className="blackboardHost" style={isInline ? { height: state.height } : undefined}>
			<div
				ref={canvasRef}
				className="blackboardCanvas"
				onDragOver={event => {
					if (event.dataTransfer.types.includes(blackboardObjectDragType)) {
						event.preventDefault();
						event.stopPropagation();
						event.dataTransfer.dropEffect = 'copy';
					};
				}}
				onDrop={onDrop}
			>
				<div ref={stageRef} className="blackboardStage" style={{ minWidth: extent.width || undefined, minHeight: extent.height || undefined }}>
				{placedIds.filter(id => objects.has(id)).map(id => {
					const point = state.positions[id];
					const name = U.Object.name(objects.get(id));
					return (
						<div key={id} ref={node => { if (node) markers.current.set(id, node); else markers.current.delete(id); }}
							className="blackboardMarker" tabIndex={-1} title={name}
							style={{ left: point.x, top: point.y }}
							onMouseDown={event => event.stopPropagation()}>
							<span className="blackboardMarkerDot" />
							<span className="blackboardMarkerName">{name}</span>
							<button type="button" className="blackboardMarkerRemove" aria-label={translate('blockDataviewBlackboardRemove')} onClick={() => remove(id)}>
								<Icon name="common/close" size={14} />
							</button>
						</div>
					);
				})}
				</div>
			</div>
			<BlackboardDrawer records={records} placedIds={placedIds} onPlace={onPlace} onLocate={onLocate} />
			{isInline && (
				<button type="button" className="blackboardResize" aria-label={translate('blockDataviewBlackboardResize')}
					role="separator" aria-orientation="horizontal" aria-valuemin={MIN_HEIGHT} aria-valuemax={MAX_HEIGHT} aria-valuenow={state.height}
					onPointerDown={onResizeStart} onPointerMove={onResizeMove} onPointerUp={onResizeEnd} onLostPointerCapture={onResizeEnd}
					onMouseDown={event => event.stopPropagation()}
					onKeyDown={event => {
						if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
							event.preventDefault();
							event.stopPropagation();
							onStateChange({ height: clampHeight(state.height + (event.key === 'ArrowDown' ? 20 : -20)) });
						};
					}}>
					<Icon name="common/resize" size={20} />
				</button>
			)}
		</div>
	);
});

export default BlackboardHost;
