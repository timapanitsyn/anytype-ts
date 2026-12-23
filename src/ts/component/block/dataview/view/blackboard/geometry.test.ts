import { describe, expect, it } from 'vitest';
import { availableCard, autoRoute, edgeCurve, fitCamera, magneticTarget, overlaps, resizeCard, viewport, worldPoint, zoomAt } from './geometry';

describe('Blackboard canvas geometry', () => {
	it('keeps the cursor world point fixed during zoom', () => {
		const camera = { x: 120, y: -70, zoom: 0.6 };
		const cursor = { x: 43, y: 180 };
		expect(worldPoint(cursor, zoomAt(camera, cursor, 1.8))).toEqual(worldPoint(cursor, camera));
	});

	it('preserves opposite sides when resizing to the minimum size', () => {
		const rect = { x: -40, y: -20, width: 200, height: 190 };
		const smaller = resizeCard(rect, 'nw', 200, 200);
		expect(smaller.width).toBe(164);
		expect(smaller.height).toBe(95);
		expect(smaller.x + smaller.width).toBe(rect.x + rect.width);
		expect(smaller.y + smaller.height).toBe(rect.y + rect.height);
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

	it('places outside existing resized cards even for zero columns and dense positions', () => {
		const positions = { first: { x: 0, y: 0, width: 400, height: 800 } };
		const point = availableCard(positions, { x: 16, y: 16 }, 0);
		expect(overlaps(point, positions.first)).toBe(false);
	});
});
