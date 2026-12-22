import { changeLinks } from './drag';

export function confirmRemoveGroupValue (
	value: string,
	valueName: string,
	propertyName: string,
	readValues: () => string[] | null,
	writeValues: (values: string[]) => void,
) {
	const current = readValues();
	if (!current || !value || !current.includes(value)) return;

	S.Popup.open('confirm', {
		data: {
			title: U.String.sprintf(translate('blockDataviewRemoveGroupValueConfirm'),
				U.String.htmlSpecialChars(valueName), U.String.htmlSpecialChars(propertyName)),
			textConfirm: translate('blockDataviewRemoveGroupValueAction'),
			colorConfirm: 'red',
			onConfirm: () => {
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
