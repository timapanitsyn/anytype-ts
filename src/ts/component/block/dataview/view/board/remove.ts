import { changeLinks } from './drag';

export function confirmRemoveGroupValue (
	value: string,
	valueName: string,
	propertyName: string,
	readValues: () => string[] | null,
	writeValues: (values: string[]) => void,
	element: HTMLElement,
) {
	const current = readValues();
	if (!current || !value || !current.includes(value)) return;

	const name = U.String.sprintf(translate('blockDataviewRemoveGroupValueAction'),
		U.String.htmlSpecialChars(valueName || propertyName));
	S.Menu.open('select', {
		className: 'groupLinkActions removeGroupValueAction',
		element,
		data: {
			options: [ {
				id: 'remove',
				name,
				iconParam: { name: 'menu/action/remove' },
				tooltipParam: { text: name },
			} ],
			noVirtualisation: true,
			onSelect: () => {
				const live = readValues();
				const next = live && changeLinks(live, value, '', 'remove');
				if (!next) {
					Preview.toastShow({ text: translate('blockDataviewRemoveGroupValueConflict') });
					return;
				};
				writeValues(next);
			},
		},
	});
};
