import { describe, expect, it } from 'vitest';
import { availableCard, autoRoute, edgeCurve, fitCamera, gridInterval, magneticTarget, MIN_CARD_HEIGHT, MIN_WIDTH, moveCards, newBlackboardCardSize, overlaps, resizeCard, viewport, worldPoint, zoomAt } from './geometry';

describe('Blackboard canvas geometry', () => {
	it('keeps the cursor world point fixed during zoom', () => {
		const camera = { x: 120, y: -70, zoom: 0.6 };
		const cursor = { x: 43, y: 180 };
		expect(worldPoint(cursor, zoomAt(camera, cursor, 1.8))).toEqual(worldPoint(cursor, camera));
	});

	it('preserves opposite sides when resizing to the minimum size', () => {
		const rect = { x: -40, y: -20, width: 200, height: 190 };
		const smaller = resizeCard(rect, 'nw', 200, 200);
		expect(smaller.width).toBeGreaterThanOrEqual(MIN_WIDTH);
		expect(smaller.height).toBeGreaterThanOrEqual(MIN_CARD_HEIGHT);
		expect(smaller.x % 20).toBeCloseTo(0);
		expect(smaller.y % 20).toBeCloseTo(0);
		expect(smaller.x + smaller.width).toBe(rect.x + rect.width);
		expect(smaller.y + smaller.height).toBe(rect.y + rect.height);
	});

	it('uses a common world grid for placement, moving and every moving resize edge at every zoom', () => {
		for (const zoom of [ 0.1, 0.25, 0.5, 0.7, 1, 1.3, 1.5, 2 ]) {
			const interval = gridInterval(zoom);
			expect(interval * zoom).toBeGreaterThanOrEqual(14);
			expect(interval * zoom).toBeLessThanOrEqual(30);
			const card = availableCard({}, { x: -113, y: 57 }, 1, interval);
			for (const coordinate of [ card.x, card.y, card.x + card.width, card.y + card.height ]) {
				expect(coordinate / interval).toBeCloseTo(Math.round(coordinate / interval));
			};
			const rect = { x: -36, y: 73, width: 193, height: 183 };
			const other = { ...rect, x: 200, y: -70 };
			const moved = moveCards({ rect, other }, 'other', 17, -33, interval);
			expect(moved.other.x / interval).toBeCloseTo(Math.round(moved.other.x / interval));
			expect(moved.other.y / interval).toBeCloseTo(Math.round(moved.other.y / interval));
			expect(moved.other.x - moved.rect.x).toBe(other.x - rect.x);
			expect(moved.other.y - moved.rect.y).toBe(other.y - rect.y);
			for (const direction of [ 'n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw' ]) {
				const resized = resizeCard(rect, direction, 200, 200, interval);
				expect(resized.width).toBeGreaterThanOrEqual(MIN_WIDTH);
				expect(resized.height).toBeGreaterThanOrEqual(MIN_CARD_HEIGHT);
				if (direction.includes('w')) expect(resized.x + resized.width).toBe(rect.x + rect.width);
				else expect(resized.x).toBe(rect.x);
				if (direction.includes('n')) expect(resized.y + resized.height).toBe(rect.y + rect.height);
				else expect(resized.y).toBe(rect.y);
				const edges = [];
				if (direction.includes('w')) edges.push(resized.x);
				if (direction.includes('e')) edges.push(resized.x + resized.width);
				if (direction.includes('n')) edges.push(resized.y);
				if (direction.includes('s')) edges.push(resized.y + resized.height);
				for (const coordinate of edges) expect(coordinate / interval).toBeCloseTo(Math.round(coordinate / interval));
			};
		};
		expect(gridInterval(0)).toBe(20);
		expect(gridInterval(Infinity)).toBe(20);
	});

	it('fits negative and positive board coordinates, and culls only disjoint rectangles', () => {
		const rects = [
			{ x: -400, y: -100, width: 180, height: 100 },
			{ x: 600, y: 500, width: 200, height: 300 },
		];
		const area = viewport(fitCamera(rects, 800, 600), 800, 600);
		for (const rect of rects) {
			expect(overlaps(area, rect)).toBe(true);
			expect(area.x).toBeLessThan(rect.x);
			expect(area.x + area.width).toBeGreaterThan(rect.x + rect.width);
		};
		expect(overlaps(area, { x: 9999, y: 9999, width: 20, height: 20 })).toBe(false);
	});

	it('returns a visible path for an edge crossing the viewport with both cards outside', () => {
		const a = { x: -300, y: 50, width: 120, height: 100 };
		const b = { x: 800, y: 100, width: 130, height: 100 };
		const area = { x: 0, y: 0, width: 600, height: 350 };
		expect(overlaps(a, area)).toBe(false);
		expect(overlaps(b, area)).toBe(false);
		expect(overlaps(edgeCurve(a, b, autoRoute(a, b)).bounds, area)).toBe(true);
		expect(magneticTarget({ a, b }, 'a', { x: 805, y: 155 }, 18)).toEqual({ id: 'b', side: 'left' });
	});

	it('sizes newly placed cards for the title and up to four full property rows', () => {
		const titleOnly = newBlackboardCardSize(0, 20);
		expect(titleOnly).toEqual({ width: 220, height: 60 });
		expect(newBlackboardCardSize(1, 20).height).toBe(80);
		const withProperties = newBlackboardCardSize(4, 20);
		expect(withProperties).toEqual({ width: 220, height: 160 });
		expect(newBlackboardCardSize(20, 20)).toEqual(withProperties);
		expect(availableCard({}, { x: 0, y: 0 }, 1, 20, titleOnly)).toEqual({ x: 0, y: 0, ...titleOnly });
	});

	it('places outside existing resized cards even for zero columns and dense positions', () => {
		const positions = { first: { x: 0, y: 0, width: 400, height: 800 } };
		const point = availableCard(positions, { x: 16, y: 16 }, 0);
		expect(overlaps(point, positions.first)).toBe(false);
	});
});
