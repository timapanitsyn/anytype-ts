import { describe, expect, it } from 'vitest';
import { clippedTitleText } from './cardTitleTooltip';

const title = (dimensions: Partial<HTMLElement> = {}) => ({
	clientWidth: 140,
	clientHeight: 40,
	scrollWidth: 140,
	scrollHeight: 40,
	textContent: 'Task & <literal>',
	querySelector: () => null,
	...dimensions,
}) as HTMLElement;

describe('clipped card title', () => {
	it('returns the displayed text when the two-line clamp hides more lines', () => {
		expect(clippedTitleText(title({ scrollHeight: 60 }))).toBe('Task & <literal>');
	});

	it('detects an unbroken title that overflows horizontally', () => {
		expect(clippedTitleText(title({ scrollWidth: 200 }))).toBe('Task & <literal>');
	});

	it('does not show a tooltip when all of the title fits', () => {
		expect(clippedTitleText(title())).toBe('');
	});

	it('skips hidden elements without a measurable title', () => {
		expect(clippedTitleText(title({ clientWidth: 0 }))).toBe('');
		expect(clippedTitleText(title({ clientHeight: 0 }))).toBe('');
	});
});
