import { afterEach, describe, expect, it, vi } from 'vitest';
import { focus } from './focus';

vi.mock('./virtualBlock', () => ({ virtualBlock: { resolve: (id: string) => id } }));

const setup = (inline: boolean, insideView = false, selected = false) => {
	const id = 'view-block';
	const child = {};
	const block = { getAttribute: () => id };
	const node = {
		classes: new Set<string>(),
		closest: () => inline ? block : null,
		contains: el => el === child,
		focus: vi.fn(),
	};
	const target = { classes: new Set([ 'isKeyboardFocused', ...(selected ? [ 'isSelectionSelected' ] : []) ]) };
	vi.stubGlobal('document', { activeElement: insideView ? child : null });
	vi.stubGlobal('U', {
		Common: { esc: (value: string) => value },
		Dom: {
			select: () => node,
			get: () => target,
			selectAll: (selector: string) => selector === '.selectionTarget.isKeyboardFocused' ? [ target ] : [],
			addClass: (el, name: string) => el.classes.add(name),
			removeClass: (el, name: string) => el.classes.delete(name),
			hasClass: (el, name: string) => el.classes.has(name),
		},
	});
	focus.state = { focused: id, range: { from: 0, to: 0 } };
	return { node, target };
};

afterEach(() => {
	focus.state = { focused: '', range: { from: 0, to: 0 } };
	vi.unstubAllGlobals();
});

describe('restoring editor focus', () => {
	it('restores an inline dataview without its whole-block keyboard selection overlay', () => {
		const { node, target } = setup(true);
		focus.apply();
		expect(node.focus).toHaveBeenCalledWith({ preventScroll: true });
		expect(node.classes.has('isFocused')).toBe(true);
		expect(target.classes.has('isKeyboardFocused')).toBe(false);
	});

	it('does not steal focus from an active control inside an inline dataview', () => {
		const { node, target } = setup(true, true);
		focus.apply();
		expect(node.focus).not.toHaveBeenCalled();
		expect(target.classes.has('isKeyboardFocused')).toBe(false);
	});

	it('preserves an actual selection made through the block gripper', () => {
		const { target } = setup(true, false, true);
		focus.apply();
		expect(target.classes.has('isSelectionSelected')).toBe(true);
		expect(target.classes.has('isKeyboardFocused')).toBe(false);
	});

	it('keeps the normal non-text block keyboard focus highlight', () => {
		const { node, target } = setup(false);
		focus.apply();
		expect(node.focus).toHaveBeenCalledWith({ preventScroll: true });
		expect(target.classes.has('isKeyboardFocused')).toBe(true);
	});
});
