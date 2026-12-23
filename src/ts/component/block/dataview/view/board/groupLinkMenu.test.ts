import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openGroupLinkActionMenu } from './groupLinkMenu';

const open = vi.fn();
const apply = vi.fn();
const element = { offsetHeight: 40 } as HTMLElement;

beforeEach(() => {
	vi.clearAllMocks();
	vi.stubGlobal('S', { Menu: { open } });
	vi.stubGlobal('translate', (key: string) => key);
});
afterEach(() => vi.unstubAllGlobals());

describe('shared Move/Add group-link menu', () => {
	it('uses the native select menu with both action labels, icons, and the captured insertion edge', () => {
		const canApply = vi.fn(() => true);
		openGroupLinkActionMenu(element, true, canApply, apply);
		expect(canApply.mock.calls).toEqual([ [ 'move' ], [ 'add' ] ]);
		expect(open).toHaveBeenCalledWith('select', {
			className: 'groupLinkActions',
			element,
			offsetY: -40,
			data: {
				options: [
					{ id: 'move', action: 'move', name: 'blockDataviewBoardMoveHere', iconParam: { name: 'menu/action/move' }, disabled: false },
					{ id: 'addLink', action: 'add', name: 'blockDataviewBoardAddHere', iconParam: { name: 'plus/menu' }, disabled: false },
				],
				noVirtualisation: true,
				onSelect: expect.any(Function),
			},
		});
		const { data } = open.mock.calls[0][1];
		data.onSelect(null, data.options[0]);
		data.onSelect(null, data.options[1]);
		expect(apply.mock.calls).toEqual([ [ 'move' ], [ 'add' ] ]);
	});

	it('disables invalid actions and anchors below the target when dropping after it', () => {
		openGroupLinkActionMenu(element, false, action => action == 'move', apply);
		const { data, offsetY } = open.mock.calls[0][1];
		expect(offsetY).toBe(0);
		expect(data.options.map(it => it.disabled)).toEqual([ false, true ]);
		data.onSelect(null, data.options[1]);
		data.onSelect(null, { id: 'unknown' });
		expect(apply).not.toHaveBeenCalled();
		data.onSelect(null, data.options[0]);
		expect(apply).toHaveBeenCalledExactlyOnceWith('move');
	});
});
