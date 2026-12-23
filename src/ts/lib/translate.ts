import defaultData from 'json/text.json';
import discussionsRu from 'json/discussions.ru-RU.json';
import calendarWeekRu from 'json/calendarWeek.ru-RU.json';
import kanbanRu from 'json/kanban.ru-RU.json';
import blackboardRu from 'json/blackboard.ru-RU.json';

type TranslationData = Record<string, string>;

const localRu: TranslationData = { ...discussionsRu, ...calendarWeekRu, ...kanbanRu, ...blackboardRu };
const langModules = import.meta.glob('../../../dist/lib/json/lang/*.json', { eager: true }) as Record<string, { default: TranslationData }>;

/**
 * Translates a key to display text in the user's language.
 * @param {string} key - The key of the text as found in the json/text.json file.
 * @param {string} [force] - Optional language code to force translation.
 * @returns {string} The translated display text.
 * Defaults to the default lang set in constant.json (english)
 */
export const translate = (key: string, force?: string): string => {
	const lang = force || S.Common.interfaceLang;

	let data: TranslationData | undefined;
	if (lang != J.Constant.default.interfaceLang) {
		const langPath = `../../../dist/lib/json/lang/${lang}.json`;
		const mod = langModules[langPath];
		if (mod) {
			data = (mod.default || mod) as TranslationData;
		};
	} else {
		data = defaultData as TranslationData;
	};

	const localData = lang == 'ru-RU' ? localRu : undefined;
	return localData?.[key] || data?.[key] || (defaultData as TranslationData)[key] || `⚠️${key}⚠️`;
};
