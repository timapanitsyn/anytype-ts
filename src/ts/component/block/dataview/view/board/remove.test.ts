import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import UtilString from 'Lib/util/string';
import russian from 'json/kanban.ru-RU.json';
import { confirmRemoveGroupValue } from './remove';

const { default: english } = await vi.importActual<{ default: typeof import('json/text.json') }>('json/text.json');

describe('group value removal confirmation', () => {
	const open = vi.fn();
	const toastShow = vi.fn();
	const write = vi.fn();
	let values: string[] | null;
	const element = {} as HTMLElement;
	const confirm = () => open.mock.calls[0][1].data.onSelect();
	const remove = () => confirmRemoveGroupValue('a', 'Anna & Co. <team>', 'Assignee', () => values, write, element);

	beforeEach(() => {
		vi.clearAllMocks();
		values = [ 'a', 'b' ];
		vi.stubGlobal('U', { String: UtilString });
		vi.stubGlobal('S', { Menu: { open } });
		vi.stubGlobal('Preview', { toastShow });
		vi.stubGlobal('translate', (key: string) => english[key]);
	});

	afterEach(() => vi.unstubAllGlobals());

	it('opens one native select action at the remove button with the escaped label and full tooltip', () => {
		remove();
		const name = 'Remove “Anna &amp; Co. &lt;team&gt;”';
		expect(open).toHaveBeenCalledWith('select', {
			className: 'groupLinkActions removeGroupValueAction',
			element,
			data: expect.objectContaining({
				options: [ { id: 'remove', name, iconParam: { name: 'menu/action/remove' }, tooltipParam: { text: name } } ],
				noVirtualisation: true,
			}),
		});
		expect(write).not.toHaveBeenCalled();
	});

	it('uses the localized Russian removal action and value name', () => {
		vi.stubGlobal('translate', (key: string) => russian[key]);
		confirmRemoveGroupValue('a', 'Анна', 'Исполнитель', () => values, write, element);
		expect(open.mock.calls[0][1].data.options[0].name).toBe('Убрать «Анна»');
	});

	it('falls back to the property name when the group value has no resolved name', () => {
		confirmRemoveGroupValue('a', '', 'Assignee', () => values, write, element);
		expect(open.mock.calls[0][1].data.options[0].name).toBe('Remove “Assignee”');
	});

	it('removes just the confirmed value, retaining other live values added while the popup was open', () => {
		remove();
		values = [ 'a', 'b', 'c' ];
		confirm();
		expect(write).toHaveBeenCalledExactlyOnceWith([ 'b', 'c' ]);
	});

	it('can clear the last value', () => {
		values = [ 'a' ];
		remove();
		confirm();
		expect(write).toHaveBeenCalledExactlyOnceWith([]);
	});

	it.each([ { live: [ 'b' ] }, { live: null } ])('rejects a stale value or inaccessible card ($live) at confirmation', ({ live }) => {
		remove();
		values = live;
		confirm();
		expect(write).not.toHaveBeenCalled();
		expect(toastShow).toHaveBeenCalledOnce();
	});

	it('does not open a confirmation for a missing value', () => {
		values = [ 'b' ];
		remove();
		expect(open).not.toHaveBeenCalled();
		expect(write).not.toHaveBeenCalled();
	});
});
