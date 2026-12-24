import { describe, expect, it, vi } from 'vitest';
import { bindCellOutsideDismiss } from './outsideDismiss';

function fixture () {
	const listeners = new Map<string, EventListener>();
	const target = {
		addEventListener: vi.fn((name: string, handler: EventListener) => listeners.set(name, handler)),
		removeEventListener: vi.fn((name: string) => listeners.delete(name)),
	};
	const fire = (name: string, selector: string) => {
		listeners.get(name)?.({
			target: { closest: (candidate: string) => candidate === selector ? {} : null },
		} as unknown as Event);
	};
	return { listeners, target, fire };
};

describe('Native cell outside dismissal', () => {
	it('dismisses canvas menus on pointerdown capture without waiting for mousedown', () => {
		const { target, fire } = fixture();
		const close = vi.fn();
		bindCellOutsideDismiss(target as unknown as EventTarget, '#own-cell', close, true);
		expect(target.addEventListener).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
		fire('pointerdown', '#own-cell');
		fire('pointerdown', '.menus');
		expect(close).not.toHaveBeenCalled();
		fire('pointerdown', '.blackboardCanvas');
		expect(close).toHaveBeenCalledTimes(1);
		expect(target.removeEventListener).toHaveBeenCalledWith('pointerdown', expect.any(Function), true);
		fire('pointerdown', '.blackboardCanvas');
		expect(close).toHaveBeenCalledTimes(1);
	});

	it('keeps ordinary cells on the native mousedown path', () => {
		const { target, fire } = fixture();
		const close = vi.fn();
		const cleanup = bindCellOutsideDismiss(target as unknown as EventTarget, '#own-cell', close);
		expect(target.addEventListener).toHaveBeenCalledWith('mousedown', expect.any(Function), false);
		fire('pointerdown', '.other-cell');
		expect(close).not.toHaveBeenCalled();
		fire('mousedown', '.other-cell');
		expect(close).toHaveBeenCalledTimes(1);
		cleanup();
	});
});
