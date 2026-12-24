import type { BlackboardPoint } from './model';

export interface Point { x: number; y: number };
export interface Rect extends Point { width: number; height: number };
export interface Camera extends Point { zoom: number };
export type PortSide = 'left' | 'top' | 'right' | 'bottom';
export interface Route { from: PortSide; to: PortSide };

export const SIDES: PortSide[] = [ 'left', 'top', 'right', 'bottom' ];
export const DEFAULT_CAMERA: Camera = { x: 0, y: 0, zoom: 1 };
export const CARD_WIDTH = 192;
export const CARD_HEIGHT = 188;
export const MIN_WIDTH = 164;
export const MIN_CARD_HEIGHT = 50;
export const clampZoom = (zoom: number) => Math.min(2, Math.max(0.1, zoom));
// Every visible dot corresponds to a multiple of this world-space interval.
export const gridInterval = (zoom: number) => {
	if (!Number.isFinite(zoom) || zoom <= 0) return 20;
	zoom = clampZoom(zoom);
	let interval = 20;
	while (interval * zoom < 14) interval *= 2;
	while (interval * zoom > 30) interval /= 2;
	return interval;
};

const snap = (value: number, interval: number) => Math.round(value / interval) * interval;

export const moveCards = (rects: Record<string, Rect>, anchor: string, dx: number, dy: number, interval: number) => {
	const reference = rects[anchor] || Object.values(rects)[0];
	if (!reference) return rects;
	const offset = { x: snap(reference.x + dx, interval) - reference.x, y: snap(reference.y + dy, interval) - reference.y };
	return Object.fromEntries(Object.entries(rects).map(([ id, rect ]) => [ id, { ...rect, x: rect.x + offset.x, y: rect.y + offset.y } ]));
};
export const cardRect = (point: BlackboardPoint): Rect => ({
	x: point.x, y: point.y,
	width: point.width ?? CARD_WIDTH,
	height: point.height ?? CARD_HEIGHT,
});

export const worldPoint = (point: Point, camera: Camera): Point => ({
	x: (point.x - camera.x) / camera.zoom,
	y: (point.y - camera.y) / camera.zoom,
});

export const zoomAt = (camera: Camera, point: Point, factor: number): Camera => {
	const zoom = clampZoom(camera.zoom * factor);
	const world = worldPoint(point, camera);
	return { x: point.x - world.x * zoom, y: point.y - world.y * zoom, zoom };
};

export const viewport = (camera: Camera, width: number, height: number, padding = 0): Rect => ({
	...worldPoint({ x: -padding, y: -padding }, camera),
	width: (width + padding * 2) / camera.zoom,
	height: (height + padding * 2) / camera.zoom,
});

export const overlaps = (a: Rect, b: Rect) => (
	a.x <= b.x + b.width && a.x + a.width >= b.x &&
	a.y <= b.y + b.height && a.y + a.height >= b.y
);

const boundingRect = (points: Point[]): Rect => {
	const xs = points.map(p => p.x);
	const ys = points.map(p => p.y);
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
};

export const fitCamera = (rects: Rect[], width: number, height: number): Camera => {
	if (!rects.length) return DEFAULT_CAMERA;
	const bounds = rects.reduce((a, b) => boundingRect([
		a, b, { x: a.x + a.width, y: a.y + a.height }, { x: b.x + b.width, y: b.y + b.height },
	]));
	const zoom = clampZoom(Math.min(Math.max(1, width - 80) / bounds.width, Math.max(1, height - 80) / bounds.height, 1.3));
	return {
		x: width / 2 - (bounds.x + bounds.width / 2) * zoom,
		y: height / 2 - (bounds.y + bounds.height / 2) * zoom,
		zoom,
	};
};

export const resizeCard = (rect: Rect, direction: string, dx: number, dy: number, interval = 20): Rect => {
	let { x, y } = rect;
	let right = x + rect.width;
	let bottom = y + rect.height;
	if (direction.includes('w')) x = Math.min(snap(x + dx, interval), Math.floor((right - MIN_WIDTH) / interval) * interval);
	if (direction.includes('e')) right = Math.max(snap(right + dx, interval), Math.ceil((x + MIN_WIDTH) / interval) * interval);
	if (direction.includes('n')) y = Math.min(snap(y + dy, interval), Math.floor((bottom - MIN_CARD_HEIGHT) / interval) * interval);
	if (direction.includes('s')) bottom = Math.max(snap(bottom + dy, interval), Math.ceil((y + MIN_CARD_HEIGHT) / interval) * interval);
	return { x, y, width: right - x, height: bottom - y };
};

export const portPoint = (rect: Rect, side: PortSide): Point => ({
	x: side === 'left' ? rect.x : side === 'right' ? rect.x + rect.width : rect.x + rect.width / 2,
	y: side === 'top' ? rect.y : side === 'bottom' ? rect.y + rect.height : rect.y + rect.height / 2,
});

const normal = (side: PortSide): Point => ({
	x: side === 'left' ? -1 : side === 'right' ? 1 : 0,
	y: side === 'top' ? -1 : side === 'bottom' ? 1 : 0,
});

export const edgeKey = (from: string, to: string) => JSON.stringify([ from, to ]);

export const autoRoute = (from: Rect, to: Rect): Route => {
	const dx = to.x + to.width / 2 - from.x - from.width / 2;
	const dy = to.y + to.height / 2 - from.y - from.height / 2;
	if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { from: 'right', to: 'left' } : { from: 'left', to: 'right' };
	return dy >= 0 ? { from: 'bottom', to: 'top' } : { from: 'top', to: 'bottom' };
};

export const edgeCurve = (source: Rect, target: Rect, route: Route) => {
	const start = portPoint(source, route.from);
	const end = portPoint(target, route.to);
	const a = normal(route.from);
	const b = normal(route.to);
	const distance = Math.max(36, Math.min(200, Math.hypot(end.x - start.x, end.y - start.y) * 0.45));
	const p = { x: start.x + a.x * distance, y: start.y + a.y * distance };
	const q = { x: end.x + b.x * distance, y: end.y + b.y * distance };
	return {
		path: `M${start.x} ${start.y} C${p.x} ${p.y} ${q.x} ${q.y} ${end.x} ${end.y}`,
		bounds: boundingRect([ start, p, q, end ]),
	};
};

export const magneticTarget = (rects: Record<string, Rect>, exclude: string, point: Point, padding: number) => {
	let target: { id: string; side: PortSide } = null;
	let best = Infinity;
	for (const [ id, rect ] of Object.entries(rects)) {
		if (id === exclude || !overlaps(rect, { x: point.x - padding, y: point.y - padding, width: padding * 2, height: padding * 2 })) continue;
		for (const side of SIDES) {
			const port = portPoint(rect, side);
			const distance = Math.hypot(point.x - port.x, point.y - port.y);
			if (distance < best) {
				best = distance;
				target = { id, side };
			};
		};
	};
	return target;
};

// A title, card padding and border occupy 46 px. Each property row uses 25 px.
export const newBlackboardCardSize = (rowCount: number, interval: number) => ({
	width: Math.max(snap(220, interval), Math.ceil(MIN_WIDTH / interval) * interval),
	height: Math.ceil(Math.max(MIN_CARD_HEIGHT, 50 + 25 * Math.min(rowCount, 4)) / interval) * interval,
});

export const availableCard = (positions: Record<string, BlackboardPoint>, point: Point, columns: number, interval = 20, size?: Pick<Rect, 'width' | 'height'>): Rect => {
	const occupied = Object.values(positions).map(cardRect);
	columns = Math.max(1, Math.floor(columns) || 1);
	const rect = {
		x: snap(point.x, interval), y: snap(point.y, interval),
		width: size?.width ?? Math.max(snap(CARD_WIDTH, interval), Math.ceil(MIN_WIDTH / interval) * interval),
		height: size?.height ?? Math.max(snap(CARD_HEIGHT, interval), Math.ceil(MIN_CARD_HEIGHT / interval) * interval),
	};
	const stepX = rect.width + Math.ceil(32 / interval) * interval;
	const stepY = rect.height + Math.ceil(32 / interval) * interval;
	for (let i = 0; i < 128; i++) {
		const candidate = { ...rect, x: rect.x + (i % columns) * stepX, y: rect.y + Math.floor(i / columns) * stepY };
		if (!occupied.some(other => overlaps(candidate, other))) return candidate;
	};
	return { ...rect, y: Math.ceil(occupied.reduce((bottom, other) => Math.max(bottom, other.y + other.height + 32), rect.y) / interval) * interval };
};
