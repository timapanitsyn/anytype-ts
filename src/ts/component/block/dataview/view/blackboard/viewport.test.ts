import { describe, expect, it, vi } from 'vitest';
import { blackboardViewportSize } from './view';

vi.mock('./host', () => ({ default: () => null }));

const container = (left: number, top: number, width: number, height: number) => ({
	getBoundingClientRect: () => ({ left, top }), clientTop: 1, clientLeft: 1, clientWidth: width, clientHeight: height,
}) as HTMLElement;
const node = (left: number, top: number, marginLeft = '') => ({
	getBoundingClientRect: () => ({ left, top }), style: { marginLeft },
}) as HTMLElement;

describe('Blackboard viewport sizing', () => {
	it('uses the remaining space below the header in an offset page container', () => {
		expect(blackboardViewportSize(container(300, 50, 900, 600), node(349, 280))).toEqual({
			width: '900px', height: '371px', marginLeft: '-48px',
		});
	});
	it('keeps the existing horizontal correction and follows later filter/header changes', () => {
		expect(blackboardViewportSize(container(300, 50, 900, 600), node(301, 345, '-48px'))).toEqual({
			width: '900px', height: '306px', marginLeft: '-48px',
		});
	});
	it('does not impose a minimum board height on short windows', () => {
		expect(blackboardViewportSize(container(0, 0, 500, 300), node(49, 290))).toEqual({
			width: '500px', height: '11px', marginLeft: '-48px',
		});
		expect(blackboardViewportSize(container(0, 0, 500, 300), node(49, 310)).height).toBe('0px');
	});
});
