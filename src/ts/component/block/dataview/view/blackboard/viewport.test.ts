import { describe, expect, it, vi } from 'vitest';
import { blackboardHorizontalBounds, blackboardViewportSize, expandedBlackboardBounds } from './view';

vi.mock('./host', () => ({ default: () => null }));

const container = (left: number, top: number, width: number, height: number) => ({
	getBoundingClientRect: () => ({ left, top, width: width + 2 }), clientTop: 1, clientLeft: 1, clientWidth: width, clientHeight: height,
}) as HTMLElement;
const node = (left: number, top: number, marginLeft = '') => ({
	getBoundingClientRect: () => ({ left, top }), style: { marginLeft },
}) as HTMLElement;

describe('Blackboard viewport sizing', () => {
	it('uses the remaining space below the header in an offset page container', () => {
		expect(blackboardViewportSize(container(300, 50, 900, 600), node(349, 280))).toEqual({
			width: '886px', height: '371px', marginLeft: '-41px',
		});
	});
	it('keeps the existing horizontal correction and follows later filter/header changes', () => {
		expect(blackboardViewportSize(container(300, 50, 900, 600), node(308, 345, '-41px'))).toEqual({
			width: '886px', height: '306px', marginLeft: '-41px',
		});
	});
	it('keeps the board usable on short windows or below a tall title', () => {
		expect(blackboardViewportSize(container(0, 0, 500, 300), node(49, 290))).toEqual({
			width: '486px', height: '160px', marginLeft: '-41px',
		});
		expect(blackboardViewportSize(container(0, 0, 500, 300), node(49, 310)).height).toBe('160px');
	});
	it('fits the expanded dataview inside the page below its native header and follows sidebar resizing', () => {
		const header = { getBoundingClientRect: () => ({ bottom: 102 }) } as HTMLElement;
		expect(expandedBlackboardBounds(container(300, 50, 900, 600), header)).toEqual({ left: 308, top: 102, width: 886, height: 549 });
		expect(expandedBlackboardBounds(container(400, 50, 600, 500), header)).toEqual({ left: 408, top: 102, width: 586, height: 449 });
	});
	it('balances the left inset against a real right scrollbar gutter', () => {
		const page = { ...container(300, 50, 900, 600), getBoundingClientRect: () => ({ left: 300, top: 50, width: 920 }) } as HTMLElement;
		expect(blackboardHorizontalBounds(page)).toEqual({ left: 319, width: 882 });
	});
});
