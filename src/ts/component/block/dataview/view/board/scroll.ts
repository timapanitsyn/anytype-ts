import NativeScrollbar from 'Lib/util/stickyScrollbar';

type ScrollSync = (main: HTMLElement, sticky: HTMLElement, isSyncing: boolean) => boolean;

interface PendingScroll {
	source: HTMLElement;
	left: number;
	sourceMax: number;
	targetMax: number;
};

// Custom multi-value boards may have many columns and different main and
// sticky viewport widths. Native scroll events are deferred, so a synchronous
// guard alone can allow the rounded position to feed back to the source.
export class BoardScrollSync {
	private pending = new WeakMap<HTMLElement, PendingScroll>();

	private sync (source: HTMLElement, target: HTMLElement, isSyncing: boolean, update: () => boolean): boolean {
		if (!source || !target || isSyncing) return isSyncing;

		const sourceMax = source.scrollWidth - source.clientWidth;
		const targetMax = target.scrollWidth - target.clientWidth;
		const pending = this.pending.get(source);
		if (pending?.source === target && pending.left === source.scrollLeft && pending.sourceMax === targetMax && pending.targetMax === sourceMax) return false;
		this.pending.delete(source);

		const previous = target.scrollLeft;
		const status = update();
		// Record the actual position after the browser rounds or clamps it.
		if (target.scrollLeft !== previous) {
			this.pending.set(target, { source, left: target.scrollLeft, sourceMax, targetMax });
		};
		return status;
	};

	syncFromMain: ScrollSync = (main, sticky, isSyncing) => {
		return this.sync(main, sticky, isSyncing, () => NativeScrollbar.syncFromMain(main, sticky, isSyncing));
	};

	syncFromSticky: ScrollSync = (main, sticky, isSyncing) => {
		return this.sync(sticky, main, isSyncing, () => NativeScrollbar.syncFromSticky(main, sticky, isSyncing));
	};
};
