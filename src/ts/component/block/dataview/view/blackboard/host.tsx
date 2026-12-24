import React, { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { computed } from 'mobx';
import { observer } from 'mobx-react-lite';
import { Icon } from 'Component';
import * as I from 'Interface';
import { getCardColor } from 'Lib/cardColor';
import BlackboardDrawer, { blackboardObjectDragType } from './drawer';
import BlackboardCard, { getBlackboardCardRelations } from './card';
import type { BlackboardHostRef } from './view';
import { BLACKBOARD_LINK_KEY, canUpdateLinks, canWriteBlackboardView, getBlackboardConnectionProperty, getBlackboardLinkKey, getLinks, isBlackboardLinkKey, updateLink } from './links';
import { BlackboardState, MAX_HEIGHT, MIN_HEIGHT, clampHeight, getBlackboardQuery, getBlackboardCardKeys } from './model';
import { canPublishBlackboardMode, getBlackboardPreferenceKey, getSharedBlackboardMode, hasCurrentBlackboardMode, isBlackboardEnabled, publishBlackboardMode, useBlackboardColorRelationKey, useSharedBlackboardMode } from './layoutPreference';
import { getBlackboardMigrationStatus, migrateBlackboardLinks, retryBlackboardMigration } from './migration';
import { getBlackboardLayoutProperty, isBlackboardLayoutKey } from './sharedMode';
import { BlackboardGeometryPatch, blackboardGeometrySnapshot, getBlackboardGeometryKey, getBlackboardGeometryProperty, isBlackboardGeometryKey, sameBlackboardPosition, updateBlackboardGeometry } from './sharedGeometry';
import { detectArchivedBoardProperties, restoreArchivedBoardProperties } from './viewCleanup';
import {
	Camera, Point, Rect, PortSide, Route, SIDES, DEFAULT_CAMERA,
	autoRoute, availableCard, cardRect, edgeCurve, edgeKey, fitCamera, magneticTarget, overlaps,
	gridInterval, moveCards, newBlackboardCardSize, portPoint, resizeCard, viewport, worldPoint, zoomAt,
} from './geometry';

interface Props extends I.ViewComponent {
	state: BlackboardState;
	onStateChange: (patch: Partial<BlackboardState> | ((previous: BlackboardState) => Partial<BlackboardState>)) => void;
	fullWindow: boolean;
	onToggleFullWindow: () => void;
};

interface Edge {
	id: string;
	from: string;
	to: string;
	route: Route;
	path: string;
	bounds: Rect;
};

interface Gesture {
	pointerId: number;
	kind: 'pan' | 'move' | 'resize' | 'connect' | 'select';
	start: Point;
	camera: Camera;
	id?: string;
	side?: PortSide;
	direction?: string;
	rects?: Record<string, Rect>;
	selection: Set<string>;
	moved: boolean;
	additive: boolean;
	openOnClick: boolean;
	connectionKey?: string;
};

interface Preview {
	camera?: Camera;
	positions?: Record<string, Rect>;
	selectionRect?: Rect;
	connection?: { from: Point; to: Point; target?: { id: string; side: PortSide } };
};

const directions = [ 'n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw' ];
type GeometryPatch = BlackboardGeometryPatch;

// Convert a canvas change to per-card writes. A filtered-out card never becomes
// a removal: only entries explicitly changed by the gesture are included.
function geometryPatches (previous: BlackboardState, patch: Partial<BlackboardState>) {
	const result = new Map<string, GeometryPatch>();
	const get = (id: string) => {
		if (!result.has(id)) result.set(id, {});
		return result.get(id);
	};
	if (patch.positions) {
		for (const id of new Set([ ...Object.keys(previous.positions), ...Object.keys(patch.positions) ])) {
			const point = patch.positions[id] || null;
			if (!sameBlackboardPosition(previous.positions[id], point)) {
				const value = get(id);
				value.expectedPosition = previous.positions[id] || null;
				value.position = point;
			};
		};
	};
	if (patch.routes) {
		for (const key of new Set([ ...Object.keys(previous.routes || {}), ...Object.keys(patch.routes) ])) {
			const route = patch.routes[key] || null;
			if (JSON.stringify(previous.routes?.[key] || null) === JSON.stringify(route)) continue;
			try {
				const [relation, edge] = JSON.parse(key);
				const [from] = JSON.parse(edge);
				if (typeof from !== 'string' || !isBlackboardLinkKey(relation) || relation === BLACKBOARD_LINK_KEY) continue;
				const target = get(from);
				target.routes = { ...target.routes, [edge]: route };
			} catch { /* ignore invalid legacy route keys */ };
		};
	};
	return result;
};

const sameRect = (a: Point, b: Point): Rect => ({
	x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y),
});

const BlackboardHost = forwardRef<BlackboardHostRef, Props>((props, ref) => {
	const { state: localState, onStateChange: updateLocalState, isInline, rootId, block, readonly } = props;
	const hostRef = useRef<HTMLDivElement>(null);
	const canvasRef = useRef<HTMLDivElement>(null);
	const wheelTimer = useRef(0);
	const resizeStart = useRef<{ y: number; height: number; pointerId: number; element: HTMLButtonElement }>(null);
	const activeSubId = useRef('');
	const querySignature = useRef('');
	const pendingSubs = useRef(new Set<string>());
	const mounted = useRef(false);
	const initialState = useRef(localState);
	const migrationWarning = useRef(false);
	const gesture = useRef<Gesture>(null);
	const previewRef = useRef<Preview>({});
	const latestState = useRef(localState);
	const [ subId, setSubId ] = useState('');
	const [ size, setSize ] = useState({ width: 0, height: 0 });
	const [ selection, setSelection ] = useState(new Set<string>());
	const [ selectedEdgeId, setSelectedEdgeId ] = useState('');
	const [ preview, setPreview ] = useState<Preview>({});
	const [ busyLink, setBusyLink ] = useState(false);
	const [ pendingGeometry, setPendingGeometry ] = useState(new Map<string, { token: string; patch: GeometryPatch }>());
	const markerId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
	const view = props.getView();
	const viewId = view?.id || '';
	const preferenceKey = getBlackboardPreferenceKey(rootId, block.id, viewId);
	const spaceId = S.Common.space;
	const boardPermission = { rootId, blockId: block.id, viewId, spaceId, readonly };
	const boardWritable = canWriteBlackboardView(boardPermission);
	const modeWritable = canPublishBlackboardMode(preferenceKey, readonly);
	const sharedMode = useSharedBlackboardMode(preferenceKey);
	const shared = sharedMode === 'enabled';
	const geometryKey = useMemo(() => getBlackboardGeometryProperty(rootId, block.id, viewId), [ rootId, block.id, viewId ]);
	const [ publishing, setPublishing ] = useState(false);
	const [ publishFailed, setPublishFailed ] = useState(false);
	const [ archivedProperties, setArchivedProperties ] = useState(false);
	const [ restoringProperties, setRestoringProperties ] = useState(false);
	const publishAttempt = useRef(false);
	const [ migrationStatus, setMigrationStatus ] = useState(() => getBlackboardMigrationStatus(preferenceKey));
	const [ migrationAttempt, setMigrationAttempt ] = useState(0);
	const initialMigrationStatus = useRef(migrationStatus);
	const shouldMigrate = !shared && boardWritable && modeWritable && (migrationStatus === 'snapshot' || migrationStatus === 'pending');
	const migrationAllowed = useRef(shouldMigrate);
	migrationAllowed.current = shouldMigrate;
	const initialPlacementCount = useMemo(() => Object.keys(initialState.current.positions).length, []);
	const requestedKey = useMemo(() => getBlackboardConnectionProperty(rootId, block.id, viewId), [ rootId, block.id, viewId ]);
	const activeConnectionKey = useRef(requestedKey);
	activeConnectionKey.current = requestedKey;
	const nextKey = getBlackboardLinkKey(S.Common.space, requestedKey);
	const layoutKey = getBlackboardLayoutProperty(rootId, block.id, viewId);
	const relationKeys = (props.getVisibleRelations?.() || []).map(it => it.relationKey).filter(key => key !== 'name' &&
		!isBlackboardLayoutKey(key) && !isBlackboardLinkKey(key) && !isBlackboardGeometryKey(key));
	const propertyStateSignature = [ requestedKey, geometryKey, layoutKey ].map(key => {
		const relation = S.Record.getRelationByKey(key);
		return JSON.stringify([ relation?.id, relation?.isArchived, relation?.isDeleted ]);
	}).join('|');
	const preferredColor = useBlackboardColorRelationKey(preferenceKey);
	// Subscribe to the deterministic destination key before creating it during migration.
	// Keeping that query stable until the copy completes avoids interrupting the snapshot.
	const cardKeys = getBlackboardCardKeys(props, relationKeys, shouldMigrate ? requestedKey : nextKey, preferredColor);
	const { colorRelationKey } = cardKeys;
	const keys = [ ...new Set([ ...cardKeys.keys, ...(shouldMigrate && initialMigrationStatus.current === 'snapshot' && initialPlacementCount > 1 ? [ BLACKBOARD_LINK_KEY ] : []), ...(shared ? [ geometryKey ] : []) ]) ];
	const keysSignature = JSON.stringify(keys);
	const desiredQuery = getBlackboardQuery(props, keys);
	const desiredSignature = JSON.stringify(desiredQuery);
	const currentSignature = useRef(desiredSignature);
	currentSignature.current = desiredSignature;
	const subscriptionReady = Boolean(subId && subId === activeSubId.current && querySignature.current === desiredSignature);
	const data = useMemo(() => computed(() => {
		const records = subId ? S.Record.getRecords(subId, JSON.parse(keysSignature)) : [];
		const activeGeometryKey = shared ? getBlackboardGeometryKey(spaceId, geometryKey) : '';
		const geometry = activeGeometryKey ? blackboardGeometrySnapshot(records, activeGeometryKey) : { positions: {}, routes: {} };
		const snapshot = { ...geometry, routes: Object.fromEntries(Object.entries(geometry.routes).map(([ key, route ]) => [
			JSON.stringify([ requestedKey, key ]), route,
		])) };
		return { records, objects: new Map(records.map(record => [ record.id, record ])), snapshot };
	}), [ subId, keysSignature, shared, spaceId, geometryKey, requestedKey ]).get();
	const { records, objects, snapshot } = data;
	const state = useMemo(() => {
		if (!shared) return localState;
		const positions = { ...snapshot.positions };
		const routes = { ...snapshot.routes };
		for (const [ id, { patch } ] of pendingGeometry) {
			if (patch.position === null) delete positions[id];
			else if (patch.position) positions[id] = patch.position;
			for (const [ edge, route ] of Object.entries(patch.routes || {})) {
				const key = JSON.stringify([ requestedKey, edge ]);
				if (route) routes[key] = route;
				else delete routes[key];
			};
		};
		return { ...localState, positions, routes };
	}, [ shared, localState, snapshot, pendingGeometry, requestedKey ]);
	latestState.current = state;
	const geometryReadonly = Boolean(!boardWritable || !shared || archivedProperties || restoringProperties);
	const onStateChange = (next: Partial<BlackboardState> | ((previous: BlackboardState) => Partial<BlackboardState>)) => {
		if (!shared) {
			updateLocalState(next);
			return;
		};
		const previous = latestState.current;
		const patch = typeof next === 'function' ? next(previous) : next;
		const { positions, routes, ...local } = patch;
		if (Object.keys(local).length) updateLocalState(local);
		if (!canWriteBlackboardView(boardPermission) || !subscriptionReady || !mounted.current || getSharedBlackboardMode(preferenceKey) !== 'enabled' ||
			preferenceKey !== getBlackboardPreferenceKey(rootId, block.id, props.getView()?.id || '')) return;
		const entries = Array.from(geometryPatches(previous, { positions, routes }), ([ recordId, value ]) => ({ recordId, value, token: crypto.randomUUID() }));
		if (!entries.length) return;
		setPendingGeometry(previous => {
			const pending = new Map(previous);
			for (const { recordId, value, token } of entries) {
				const earlier = pending.get(recordId)?.patch;
				pending.set(recordId, { token, patch: { ...earlier, ...value, routes: { ...earlier?.routes, ...value.routes } } });
			};
			return pending;
		});
		for (const { recordId, value, token } of entries) {
			void updateBlackboardGeometry({ rootId, blockId: block.id, viewId, subId, recordId, geometryKey, patch: value, readonly, spaceId, viewName: view?.name }).then(success => {
				if (!mounted.current) return;
				setPendingGeometry(pending => {
					if (pending.get(recordId)?.token !== token) return pending;
					const next = new Map(pending);
					next.delete(recordId);
					return next;
				});
				if (!success) Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') });
			});
		};
	};
	const searchIds = props.getSearchIds?.();
	const knownEmptySnapshot = initialPlacementCount < 2 || Boolean(searchIds && !searchIds.length);
	const placedIds = useMemo(() => Object.keys(state.positions), [ state.positions ]);
	const rects = useMemo(() => {
		const result: Record<string, Rect> = Object.create(null);
		for (const id of placedIds) {
			if (subscriptionReady && objects.has(id)) result[id] = preview.positions?.[id] || cardRect(state.positions[id]);
		};
		return result;
	}, [ placedIds, objects, state.positions, preview.positions, subscriptionReady ]);
	const camera = preview.camera || state.camera || DEFAULT_CAMERA;
	const visibleArea = viewport(camera, size.width, size.height, 160);
	const visibleIds = Object.keys(rects).filter(id => overlaps(rects[id], visibleArea));
	const { edges, occupied } = useMemo(() => {
		const edges: Edge[] = [];
		const occupied = new Map<string, Set<PortSide>>();
		const usePort = (id: string, side: PortSide) => {
			if (!occupied.has(id)) occupied.set(id, new Set());
			occupied.get(id).add(side);
		};
		if (nextKey && subscriptionReady) {
			for (const [ id, rect ] of Object.entries(rects)) {
				for (const to of new Set(getLinks(objects.get(id), nextKey))) {
					if (id === to || !rects[to]) continue;
					const key = edgeKey(id, to);
					const route = state.routes?.[JSON.stringify([ nextKey, key ])] || autoRoute(rect, rects[to]);
					usePort(id, route.from);
					usePort(to, route.to);
					edges.push({ id: JSON.stringify([ nextKey, key ]), from: id, to, route, ...edgeCurve(rect, rects[to], route) });
				};
			};
		};
		return { edges, occupied };
	}, [ rects, objects, state.routes, nextKey, subscriptionReady ]);
	const selectedEdge = edges.find(edge => edge.id === selectedEdgeId);

	const updatePreview = (value: Preview) => {
		previewRef.current = value;
		setPreview(value);
	};

	const stopSubscription = () => {
		const id = activeSubId.current;
		activeSubId.current = '';
		if (id && !pendingSubs.current.has(id)) U.Subscription.destroyList([ id ], true);
	};

	const load = () => {
		const query = desiredQuery;
		const signature = desiredSignature;
		if (activeSubId.current && querySignature.current === signature) return;
		stopSubscription();
		setSubId('');
		if (!query) return;
		querySignature.current = signature;
		const id = `blackboard-${crypto.randomUUID()}`;
		activeSubId.current = id;
		pendingSubs.current.add(id);
		U.Subscription.subscribe({ ...query, subId: id }, message => {
			pendingSubs.current.delete(id);
			if (activeSubId.current !== id || message.error.code) {
				U.Subscription.destroyList([ id ], true);
				if (activeSubId.current === id) {
					activeSubId.current = '';
					if (shouldMigrate && !migrationWarning.current) {
						migrationWarning.current = true;
						Preview.toastShow({ text: translate('blockDataviewBlackboardMigrationRead') });
					};
				};
				return;
			};
			setSubId(id);
		});
	};

	const currentCamera = () => previewRef.current.camera || latestState.current.camera || DEFAULT_CAMERA;
	const commitCamera = (next: Camera) => {
		window.clearTimeout(wheelTimer.current);
		wheelTimer.current = 0;
		onStateChange({ camera: next });
		updatePreview({});
	};
	const flushWheel = () => {
		if (wheelTimer.current) {
			window.clearTimeout(wheelTimer.current);
			wheelTimer.current = 0;
			commitCamera(currentCamera());
		};
	};
	const localPoint = (event: { clientX: number; clientY: number }): Point => {
		const bounds = canvasRef.current.getBoundingClientRect();
		return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
	};
	const place = (id: string, point: Point) => {
		const record = objects.get(id);
		if (geometryReadonly || !subscriptionReady || !canUpdateLinks(readonly, record)) return;
		const interval = gridInterval(currentCamera().zoom);
		const size = newBlackboardCardSize(getBlackboardCardRelations(relationKeys).length, interval);
		const origin = { x: point.x - size.width / 2, y: point.y - size.height / 2 };
		onStateChange(previous => previous.positions[id] ? {} : {
			positions: { ...previous.positions, [id]: availableCard(previous.positions, origin, 1, interval, size) },
		});
		setSelection(new Set([ id ]));
	};
	const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
		const id = event.dataTransfer.getData(blackboardObjectDragType);
		if (!id) return;
		event.preventDefault();
		event.stopPropagation();
		const point = worldPoint(localPoint(event), currentCamera());
		place(id, point);
	};
	const onRemoveCard = (id: string, element: HTMLElement) => {
		if (geometryReadonly || !state.positions[id] || !canUpdateLinks(readonly, objects.get(id))) return;
		const name = translate('blockDataviewBlackboardRemove');
		S.Menu.open('select', {
			className: 'groupLinkActions removeGroupValueAction',
			element,
			data: {
				options: [ { id: 'remove', name, iconParam: { name: 'menu/action/remove' } } ],
				noVirtualisation: true,
				onSelect: () => {
					if (!mounted.current || !canUpdateLinks(readonly, S.Detail.get(subId, id))) return;
					onStateChange(previous => ({ positions: Object.fromEntries(Object.entries(previous.positions).filter(([ key ]) => key !== id)) }));
					setSelection(previous => new Set([...previous].filter(key => key !== id)));
					setSelectedEdgeId('');
				},
			},
		});
	};

	const mutateLink = (from: string, to: string, route: Route | null, add: boolean) => {
		if (geometryReadonly || !shared || !subscriptionReady || busyLink || !objects.has(from) || !objects.has(to) || !canUpdateLinks(readonly, objects.get(from))) return;
		const saveRoute = (linkKey: string) => onStateChange(previous => {
			const key = JSON.stringify([ linkKey, edgeKey(from, to) ]);
			const routes = { ...previous.routes };
			if (route) routes[key] = route;
			else delete routes[key];
			return { routes };
		});
		if (add && nextKey && getLinks(objects.get(from), nextKey).includes(to)) {
			saveRoute(nextKey);
			return;
		};
		setBusyLink(true);
		updateLink({ rootId, blockId: block.id, viewId, subId, recordId: from, targetId: to, add, readonly, linkKey: requestedKey, viewName: view?.name }, (success, linkKey) => {
			setBusyLink(false);
			if (success && linkKey) {
				saveRoute(linkKey);
				if (activeConnectionKey.current === requestedKey) setSelectedEdgeId('');
			};
		});
	};

	const start = (event: React.PointerEvent<HTMLDivElement>) => {
		if (event.button !== 0 || gesture.current) return;
		const target = event.target as HTMLElement;
		if (target.closest('.blackboardEdgeHit, .removeFromBlackboard')) {
			event.stopPropagation();
			return;
		};
		event.preventDefault();
		event.stopPropagation();
		const initialCamera = currentCamera();
		flushWheel();
		canvasRef.current.focus({ preventScroll: true });
		const id = target.closest<HTMLElement>('.blackboardNode')?.dataset.id;
		const side = target.closest<HTMLElement>('.blackboardPort')?.dataset.side as PortSide;
		const direction = target.closest<HTMLElement>('.blackboardGrip')?.dataset.direction;
		const additive = event.shiftKey;
		let selected = new Set(selection);
		let kind: Gesture['kind'] = additive ? 'select' : 'pan';
		if (id) {
			if (additive) {
				if (selected.has(id)) selected.delete(id);
				else selected.add(id);
			} else if (!selected.has(id) || side || direction) {
				selected = new Set([ id ]);
			};
			if (side && shared && !geometryReadonly && subscriptionReady && !busyLink && canUpdateLinks(readonly, objects.get(id))) kind = 'connect';
			else if (side) return;
			else if (direction) kind = 'resize';
			else kind = 'move';
		} else if (!additive) {
			selected.clear();
		};
		setSelection(selected);
		setSelectedEdgeId('');
		gesture.current = {
			pointerId: event.pointerId, kind, start: localPoint(event), camera: initialCamera, id, side, direction,
			connectionKey: kind === 'connect' ? requestedKey : undefined,
			selection: selected, additive, moved: false, openOnClick: Boolean(target.closest('.blackboardCardName > .name')),
			rects: kind === 'move' ? Object.fromEntries([...selected].filter(key => rects[key] && canUpdateLinks(readonly, objects.get(key))).map(key => [ key, rects[key] ])) : kind === 'resize' ? { [id]: rects[id] } : undefined,
		};
		event.currentTarget.setPointerCapture(event.pointerId);
	};

	const move = (event: React.PointerEvent<HTMLDivElement>) => {
		const drag = gesture.current;
		if (!drag || drag.pointerId !== event.pointerId) return;
		event.stopPropagation();
		const point = localPoint(event);
		const dx = point.x - drag.start.x;
		const dy = point.y - drag.start.y;
		if (!drag.moved && Math.hypot(dx, dy) < 4) return;
		drag.moved = true;
		switch (drag.kind) {
			case 'pan':
				updatePreview({ camera: { ...drag.camera, x: drag.camera.x + dx, y: drag.camera.y + dy } });
				break;
			case 'select':
				updatePreview({ selectionRect: sameRect(point, drag.start) });
				break;
			case 'move':
				if (geometryReadonly || !drag.rects?.[drag.id]) break;
				updatePreview({ positions: moveCards(drag.rects, drag.id, dx / drag.camera.zoom, dy / drag.camera.zoom, gridInterval(drag.camera.zoom)) });
				break;
			case 'resize':
				if (geometryReadonly || !canUpdateLinks(readonly, objects.get(drag.id))) break;
				updatePreview({ positions: { [drag.id]: resizeCard(drag.rects[drag.id], drag.direction, dx / drag.camera.zoom, dy / drag.camera.zoom, gridInterval(drag.camera.zoom)) } });
				break;
			case 'connect': {
				const world = worldPoint(point, drag.camera);
				const target = magneticTarget(rects, drag.id, world, 18 / drag.camera.zoom);
				if (!rects[drag.id]) break;
				updatePreview({ connection: {
					from: portPoint(rects[drag.id], drag.side),
					to: target ? portPoint(rects[target.id], target.side) : world,
					target,
				} });
				break;
			};
		};
	};

	const finish = (save: boolean) => {
		const drag = gesture.current;
		if (!drag) return;
		gesture.current = null;
		const value = previewRef.current;
		updatePreview({});
		if (canvasRef.current.hasPointerCapture(drag.pointerId)) canvasRef.current.releasePointerCapture(drag.pointerId);
		if (!save) return;
		if (drag.moved) {
			if (value.camera) commitCamera(value.camera);
			if (value.positions && !geometryReadonly) {
				const entries = Object.entries(value.positions);
				const current = latestState.current.positions;
				const editable = Object.fromEntries(entries.filter(([ id ]) => canUpdateLinks(readonly, objects.get(id)) &&
					sameBlackboardPosition(current[id], drag.rects?.[id])));
				if (Object.keys(editable).length !== entries.length) {
					Preview.toastShow({ text: translate('blockDataviewBlackboardGeometryConflict') });
				};
				onStateChange(previous => ({ positions: { ...previous.positions, ...editable } }));
			};
			if (value.selectionRect) {
				const rect = value.selectionRect;
				const world = { ...worldPoint(rect, drag.camera), width: rect.width / drag.camera.zoom, height: rect.height / drag.camera.zoom };
				setSelection(new Set([ ...drag.selection, ...Object.keys(rects).filter(id => overlaps(world, rects[id])) ]));
			};
			if (value.connection?.target && drag.connectionKey === requestedKey) {
				const { id, side } = value.connection.target;
				mutateLink(drag.id, id, { from: drag.side, to: side }, true);
			};
		} else if (drag.kind === 'move' && drag.openOnClick && !drag.additive && objects.has(drag.id)) {
			U.Object.openPopup(objects.get(drag.id));
		};
	};

	const fit = () => {
		const left = size.width > 600 && hostRef.current?.querySelector('.blackboardDrawer.isOpen') ? 300 : 0;
		const next = fitCamera(Object.values(rects), size.width - left, size.height);
		commitCamera({ ...next, x: next.x + left });
	};
	const zoom = (factor: number) => commitCamera(zoomAt(currentCamera(), { x: size.width / 2, y: size.height / 2 }, factor));
	const onWheel = (event: WheelEvent) => {
		const fields = (event.target as HTMLElement).closest('.blackboardCardFields');
		if (fields && fields.scrollHeight > fields.clientHeight) {
			event.stopPropagation();
			return;
		};
		event.preventDefault();
		event.stopPropagation();
		if (gesture.current) return;
		updatePreview({ camera: zoomAt(currentCamera(), localPoint(event), Math.exp(-event.deltaY * 0.001)) });
		window.clearTimeout(wheelTimer.current);
		wheelTimer.current = window.setTimeout(() => {
			wheelTimer.current = 0;
			commitCamera(currentCamera());
		}, 150);
	};

	const onResizeStart = (event: React.PointerEvent<HTMLButtonElement>) => {
		if (event.button !== 0 || !hostRef.current) return;
		event.preventDefault();
		event.stopPropagation();
		resizeStart.current = { y: event.clientY, height: hostRef.current.offsetHeight, pointerId: event.pointerId, element: event.currentTarget };
		event.currentTarget.focus({ preventScroll: true });
		event.currentTarget.setPointerCapture(event.pointerId);
	};
	const onResizeMove = (event: React.PointerEvent<HTMLButtonElement>) => {
		const start = resizeStart.current;
		if (!start || !hostRef.current) return;
		event.stopPropagation();
		hostRef.current.style.height = `${clampHeight(start.height + event.clientY - start.y)}px`;
	};
	const onResizeEnd = (save: boolean) => {
		if (!resizeStart.current || !hostRef.current) return;
		const { element, pointerId, height } = resizeStart.current;
		resizeStart.current = null;
		if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
		if (save) onStateChange({ height: clampHeight(hostRef.current.offsetHeight) });
		else hostRef.current.style.height = `${height}px`;
	};

	const cancelGesture = () => {
		if (gesture.current) { finish(false); return true; }
		if (resizeStart.current) { onResizeEnd(false); return true; }
		return false;
	};
	const clearSelection = () => { setSelection(new Set()); setSelectedEdgeId(''); };
	useImperativeHandle(ref, () => ({ load, cancelGesture, clearSelection }));
	useEffect(() => {
		mounted.current = true;
		const canvas = canvasRef.current;
		const observer = new ResizeObserver(() => setSize({ width: canvas.clientWidth, height: canvas.clientHeight }));
		observer.observe(canvas);
		canvas.addEventListener('wheel', onWheel, { passive: false });
		return () => {
			mounted.current = false;
			observer.disconnect();
			canvas.removeEventListener('wheel', onWheel);
			stopSubscription();
			window.clearTimeout(wheelTimer.current);
		};
	}, []);
	useEffect(() => { finish(false); load(); }, [ desiredSignature ]);
	useEffect(() => { finish(false); setSelectedEdgeId(''); }, [ requestedKey ]);
	// Upgrade the v20 block marker to an independent per-view root detail.
	// Existing shared geometry must never be copied a second time.
	useEffect(() => {
		if (!shared || !modeWritable || hasCurrentBlackboardMode(preferenceKey)) return;
		void publishBlackboardMode(preferenceKey, true, true).then(success => {
			if (!success && mounted.current && !hasCurrentBlackboardMode(preferenceKey)) {
				Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') });
			};
		}).catch(() => Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') }));
	}, [ shared, modeWritable, preferenceKey ]);
	useEffect(() => {
		if (!shared || !boardWritable) return;
		let active = true;
		void detectArchivedBoardProperties(spaceId, rootId, block.id, viewId).then(found => {
			if (active) setArchivedProperties(found);
		});
		return () => { active = false; };
	}, [ shared, boardWritable, spaceId, rootId, block.id, viewId, propertyStateSignature ]);
	const restoreProperties = async () => {
		setRestoringProperties(true);
		try {
			const success = await restoreArchivedBoardProperties(spaceId, rootId, block.id, viewId);
			if (!mounted.current) return;
			if (success) {
				setArchivedProperties(false);
				stopSubscription();
				load();
			} else Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') });
		} finally {
			if (mounted.current) setRestoringProperties(false);
		};
	};
	useEffect(() => {
		if (initialMigrationStatus.current === 'blocked' && !readonly && !migrationWarning.current) {
			migrationWarning.current = true;
			Preview.toastShow({ text: translate('blockDataviewBlackboardMigrationStorage') });
		};
	}, [ readonly ]);
	const retryMigration = () => {
		const status = retryBlackboardMigration(preferenceKey);
		setMigrationStatus(status);
		if (status === 'blocked') Preview.toastShow({ text: translate('blockDataviewBlackboardMigrationStorage') });
		else setMigrationAttempt(value => value + 1);
	};
	useEffect(() => {
		if (!shouldMigrate || (!subscriptionReady && !knownEmptySnapshot)) return;
		const isBoardCurrent = () => mounted.current && isBlackboardEnabled(preferenceKey) && preferenceKey === getBlackboardPreferenceKey(rootId, block.id, props.getView()?.id || '');
		let active = true;
		const isCurrent = () => active && migrationAllowed.current && canWriteBlackboardView(boardPermission) &&
			canPublishBlackboardMode(preferenceKey, readonly) && isBoardCurrent() && currentSignature.current === desiredSignature && (!subscriptionReady || activeSubId.current === subId);
		const refresh = () => {
			if (isBoardCurrent()) setMigrationStatus(getBlackboardMigrationStatus(preferenceKey));
		};
		const copy = async () => {
			await migrateBlackboardLinks({
				preferenceKey, rootId, blockId: block.id, viewId, spaceId, subId, linkKey: requestedKey, viewName: view?.name, readonly,
				records: subscriptionReady ? records : [], positions: initialState.current.positions, routes: initialState.current.routes,
				isCurrent,
				onRoute: (from, to, route) => onStateChange(previous => {
					const key = JSON.stringify([ requestedKey, edgeKey(from, to) ]);
					return previous.routes?.[key] ? {} : { routes: { ...previous.routes, [key]: route } };
				}),
				onChange: refresh,
			});
			refresh();
		};
		void copy().catch(error => {
			console.warn('[Blackboard] Could not migrate connections', error);
			if (isCurrent()) Preview.toastShow({ text: translate('blockDataviewBlackboardMigrationSkipped') });
		});
		return () => { active = false; };
	}, [ shouldMigrate, subscriptionReady, knownEmptySnapshot, desiredSignature, subId, migrationAttempt ]);

	// Publish legacy local geometry only once, after the v19 arrow migration.
	// An explicit null on the card is a tombstone; a later device must never
	// restore an old placement. Keep the original local state as recovery data.
	useEffect(() => {
		if (shared || !modeWritable || publishAttempt.current || publishFailed || migrationStatus !== 'done') return;
		publishAttempt.current = true;
		setPublishing(true);
		let cancelled = false;
		const isCurrent = () => !cancelled && mounted.current && canPublishBlackboardMode(preferenceKey, readonly) &&
			isBlackboardEnabled(preferenceKey) && !getSharedBlackboardMode(preferenceKey) &&
			preferenceKey === getBlackboardPreferenceKey(rootId, block.id, props.getView()?.id || '');
		const publish = async () => {
			const patches = geometryPatches({ ...localState, positions: {}, routes: {} }, localState);
			// A legacy local layout can include objects deleted or moved to the Bin
			// months ago. Discover sources across filters; skip only confirmed
			// missing/unwritable objects and preserve their local recovery data.
			const editable = new Set<string>();
			const ids = Array.from(patches.keys());
			for (let offset = 0; offset < ids.length; offset += 200) {
				if (!isCurrent()) return false;
				const chunk = ids.slice(offset, offset + 200);
				const available = await new Promise<any[]>((resolve, reject) => {
					C.ObjectSearch(spaceId, [ { relationKey: 'id', condition: I.FilterCondition.In, value: chunk } ],
						[], J.Relation.default, '', 0, chunk.length, message => {
							if (message?.error?.code !== 0) reject(new Error('Could not read board objects'));
							else resolve(message.records || []);
						});
				});
				for (const record of available) if (canUpdateLinks(readonly, record)) editable.add(record.id);
			};
			for (const [ recordId, value ] of patches) {
				if (!isCurrent()) return false;
				if (!editable.has(recordId)) continue;
				if (!await updateBlackboardGeometry({ rootId, blockId: block.id, viewId, subId, recordId, geometryKey, patch: value, spaceId,
					viewName: view?.name, readonly, onlyIfAbsent: true })) return false;
			};
			// Automatic import must not change a mode already set on another device,
			// even if our subscription has not received that change yet.
			const success = isCurrent() && await publishBlackboardMode(preferenceKey, true, true);
			if (success && editable.size < ids.length) Preview.toastShow({ text: translate('blockDataviewBlackboardSyncSkipped') });
			return success;
		};
		void publish().then(success => {
			if (cancelled || !mounted.current) return;
			setPublishing(false);
			if (!success && !getSharedBlackboardMode(preferenceKey)) {
				setPublishFailed(true);
				Preview.toastShow({ text: translate('blockDataviewBlackboardSyncError') });
			};
		}).catch(() => {
			if (!cancelled && mounted.current) { setPublishing(false); setPublishFailed(true); };
		});
		return () => { cancelled = true; publishAttempt.current = false; };
	}, [ shared, modeWritable, publishFailed, migrationStatus ]);

	const grid = gridInterval(camera.zoom) * camera.zoom;
	const commonProps = { rootId, blockId: block.id, subId, relationKeys, viewProps: props };
	return (
		<div ref={hostRef} className="blackboardHost" style={isInline && !props.fullWindow ? { height: state.height } : undefined} onMouseDown={event => event.stopPropagation()}>
			<div ref={canvasRef} className="blackboardCanvas" tabIndex={0}
				style={{ backgroundSize: `${grid}px ${grid}px`, backgroundPosition: `${camera.x - grid / 2}px ${camera.y - grid / 2}px` }}
				onPointerDown={start} onPointerMove={move}
				onPointerUp={event => { if (gesture.current) event.stopPropagation(); finish(true); }}
				onPointerCancel={() => finish(false)} onLostPointerCapture={() => finish(false)}
				onDragOver={event => {
					if (event.dataTransfer.types.includes(blackboardObjectDragType)) {
						event.preventDefault();
						event.stopPropagation();
						event.dataTransfer.dropEffect = 'copy';
					};
				}}
				onDrop={onDrop}>
				<div className="blackboardStage" style={{ transform: `translate(${camera.x}px,${camera.y}px) scale(${camera.zoom})` }}>
					<svg className="blackboardEdges" width="1" height="1" aria-hidden="true">
						<defs>
							<marker id={markerId} markerWidth="7" markerHeight="7" refX="8" refY="3" orient="auto" overflow="visible">
								<path d="M0 0 L6 3 L0 6" fill="none" stroke="var(--color-control-accent)" />
							</marker>
						</defs>
						{edges.filter(edge => overlaps(edge.bounds, visibleArea)).map(edge => (
							<g key={edge.id}>
								<path className={`blackboardEdge ${edge.id === selectedEdgeId ? 'isSelected' : ''}`} d={edge.path} markerEnd={`url(#${markerId})`} />
								<path className="blackboardEdgeHit" d={edge.path} onPointerDown={event => {
									event.preventDefault();
									event.stopPropagation();
									canvasRef.current.focus({ preventScroll: true });
									setSelection(new Set());
									setSelectedEdgeId(edge.id);
								}} />
							</g>
						))}
						{preview.connection && <path className="blackboardEdge isPreview" d={`M${preview.connection.from.x} ${preview.connection.from.y} L${preview.connection.to.x} ${preview.connection.to.y}`} />}
					</svg>
					{visibleIds.map(id => {
						const rect = rects[id];
						const selected = selection.has(id);
						const target = preview.connection?.target;
						const color = getCardColor(objects.get(id), colorRelationKey);
						const canEditCard = canUpdateLinks(geometryReadonly, objects.get(id));
						const canConnect = canEditCard && shared && subscriptionReady && !busyLink;
						return (
							<div key={id} className={`blackboardNode ${color ? `cardColor-${color}` : ''} ${selected ? 'isSelected' : ''}`}
								data-id={id} style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }}>
								<BlackboardCard {...commonProps} record={objects.get(id)} />
								{selected && canEditCard && <Icon
									name="common/close" size={14} className="removeFromBlackboard" withBackground={true}
									tooltipParam={{ text: translate('blockDataviewBlackboardRemove') }}
									onMouseDown={event => event.stopPropagation()}
									onClick={event => { event.preventDefault(); event.stopPropagation(); onRemoveCard(id, event.currentTarget as HTMLElement); }} />}
								{canEditCard && directions.map(direction => <span key={direction} className="blackboardGrip" data-direction={direction} />)}
								{SIDES.filter(side => (selected && canEditCard) || occupied.get(id)?.has(side) || (target?.id === id && target.side === side)).map(side => (
									<button type="button" key={side} className={`blackboardPort ${target?.id === id && target.side === side ? 'isTarget' : ''}`}
										disabled={!canConnect} data-side={side} aria-label={translate('blockDataviewBlackboardPort')} />
								))}
							</div>
						);
					})}
				</div>
				{preview.selectionRect && <div className="blackboardSelection" style={{ left: preview.selectionRect.x, top: preview.selectionRect.y, width: preview.selectionRect.width, height: preview.selectionRect.height }} />}
			</div>
			<BlackboardDrawer records={subscriptionReady ? records : []} placedIds={placedIds} cardProps={commonProps}
				colorRelationKey={colorRelationKey} readOnly={geometryReadonly} />
			<div className="blackboardControls">
				<button type="button" className="blackboardFit" aria-label={translate('blockDataviewBlackboardFit')}
					title={translate('blockDataviewBlackboardFit')} onClick={fit}>
					<Icon name="type/scan" size={18} />
				</button>
				<button type="button" className="blackboardZoomButton" aria-label={translate('blockDataviewBlackboardZoomOut')} onClick={() => zoom(1 / 1.2)}>&minus;</button>
				<span>{Math.round(camera.zoom * 100)}%</span>
				<button type="button" className="blackboardZoomButton" aria-label={translate('blockDataviewBlackboardZoomIn')} onClick={() => zoom(1.2)}>+</button>
				<button type="button" className="blackboardFullWindowToggle" aria-pressed={props.fullWindow}
					aria-label={translate(props.fullWindow ? 'blockDataviewBlackboardExitFullWindow' : 'blockDataviewBlackboardFullWindow')}
					title={translate(props.fullWindow ? 'blockDataviewBlackboardExitFullWindow' : 'blockDataviewBlackboardFullWindow')}
					onClick={props.onToggleFullWindow}>
					<Icon name={props.fullWindow ? 'type/contract' : 'type/expand'} size={18} />
				</button>
				{publishing && !shared && <span>{translate('blockDataviewBlackboardSyncPublishing')}</span>}
				{publishFailed && !shared && <button type="button" className="blackboardSelectionAction" onClick={() => {
					publishAttempt.current = false;
					setPublishFailed(false);
				}}>{translate('blockDataviewBlackboardSyncRetry')}</button>}
				{!shared && boardWritable && modeWritable && (migrationStatus === 'retry' || migrationStatus === 'blocked') &&
					<button type="button" className="blackboardSelectionAction" onClick={retryMigration}>
						{translate('blockDataviewBlackboardSyncRetry')}
					</button>}
				{archivedProperties && !readonly && <button type="button" className="blackboardSelectionAction"
					disabled={restoringProperties} onClick={() => void restoreProperties()}>
					{translate('blockDataviewBlackboardRestoreProperties')}
				</button>}
				{selectedEdge && <button type="button" className="blackboardSelectionAction" disabled={geometryReadonly || busyLink || !canUpdateLinks(readonly, objects.get(selectedEdge.from))}
					onClick={() => mutateLink(selectedEdge.from, selectedEdge.to, null, false)}>
					{translate('blockDataviewBlackboardRemoveLink')} &middot; {U.Object.name(objects.get(selectedEdge.from))} &rarr; {U.Object.name(objects.get(selectedEdge.to))}
				</button>}
			</div>
			{isInline && !props.fullWindow && (
				<button type="button" className="blackboardResize" aria-label={translate('blockDataviewBlackboardResize')}
					role="separator" aria-orientation="horizontal" aria-valuemin={MIN_HEIGHT} aria-valuemax={MAX_HEIGHT} aria-valuenow={state.height}
					onPointerDown={onResizeStart} onPointerMove={onResizeMove} onPointerUp={() => onResizeEnd(true)}
					onPointerCancel={() => onResizeEnd(false)} onLostPointerCapture={() => onResizeEnd(false)}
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

export default observer(BlackboardHost);
