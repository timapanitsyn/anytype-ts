import { LinkAction } from './drag';

type DropLinkAction = Exclude<LinkAction, 'remove'>;

export function openGroupLinkActionMenu (
	element: HTMLElement,
	before: boolean,
	canApply: (action: DropLinkAction) => boolean,
	apply: (action: DropLinkAction) => void,
) {
	const options = [
		{ id: 'move', action: 'move' as const, name: translate('blockDataviewBoardMoveHere'), iconParam: { name: 'menu/action/move' }, disabled: !canApply('move') },
		{ id: 'addLink', action: 'add' as const, name: translate('blockDataviewBoardAddHere'), iconParam: { name: 'plus/menu' }, disabled: !canApply('add') },
	];
	S.Menu.open('select', {
		className: 'groupLinkActions',
		element,
		offsetY: before ? -element.offsetHeight : 0,
		data: {
			options,
			noVirtualisation: true,
			onSelect: (_event: unknown, item: { id: string }) => {
				const option = options.find(it => it.id == item.id && !it.disabled);
				if (option) apply(option.action);
			},
		},
	});
};
