import { describe, it, expect } from 'vitest';
import { BoardScrollSync } from './scroll';

describe('BoardScrollSync', () => {
	// Like Chromium at device scale 1, the native setters round to a whole pixel.
	const element = (max: number): HTMLElement => {
		let left = 0;
		return {
			clientWidth: 200,
			scrollWidth: 200 + max,
			get scrollLeft () { return left; },
			set scrollLeft (next: number) { left = Math.max(0, Math.min(max, Math.round(next))); },
		} as HTMLElement;
	};

	it('does not feed a rounded sticky position back into the main scroll', () => {
		const sync = new BoardScrollSync();
		const main = element(1000);
		const sticky = element(333);
		main.scrollLeft = 10;
		sync.syncFromMain(main, sticky, false);
		expect(sticky.scrollLeft).toBe(3);
		sync.syncFromSticky(main, sticky, false); // deferred native event
		expect(main.scrollLeft).toBe(10);
	});

	it('still follows user input on either scrollbar, including the endpoints', () => {
		const sync = new BoardScrollSync();
		const main = element(1000);
		const sticky = element(333);
		main.scrollLeft = 10;
		sync.syncFromMain(main, sticky, false);
		sticky.scrollLeft = 333;
		sync.syncFromSticky(main, sticky, false);
		expect(main.scrollLeft).toBe(1000);
		sync.syncFromMain(main, sticky, false);
		expect(sticky.scrollLeft).toBe(333);
		main.scrollLeft = 0;
		sync.syncFromMain(main, sticky, false);
		expect(sticky.scrollLeft).toBe(0);
	});

	it('does not undo a newer main scroll while an earlier sticky event is queued', () => {
		const sync = new BoardScrollSync();
		const main = element(1000);
		const sticky = element(333);
		main.scrollLeft = 10;
		sync.syncFromMain(main, sticky, false);
		main.scrollLeft = 11;
		sync.syncFromSticky(main, sticky, false);
		expect(main.scrollLeft).toBe(11);
		sync.syncFromMain(main, sticky, false);
		expect(sticky.scrollLeft).toBe(4);
	});
});
