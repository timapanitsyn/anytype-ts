import { useEffect, useRef, MouseEvent } from 'react';

const CONTROL_SELECTOR = '.weekProperty, .cellContent:not(.isName), .icon, .iconObject, .chatCounter, button, a, input, textarea, [contenteditable="true"]';

export const clippedTitleText = (title: HTMLElement): string => {
	if (!title.clientWidth || !title.clientHeight || title.querySelector('.empty')) {
		return '';
	};
	const clipped = title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight;
	return clipped ? title.textContent || '' : '';
};

export const titleHoverArea = (card: HTMLElement, target: EventTarget | null): Element | null => {
	if (!(target instanceof Element) || !card.contains(target) || target.closest(CONTROL_SELECTOR)) {
		return null;
	};
	// The native Name cell hides tooltips when the pointer leaves it. Treat
	// its area separately so the card can show the title again on its padding.
	return target.closest('.cellContent.isName') || card;
};

export const useCardTitleTooltip = (selector: string) => {
	const hover = useRef<{ area: Element; shown: boolean } | null>(null);

	const clear = () => {
		if (hover.current?.shown) {
			Preview.tooltipHide(false);
		};
		hover.current = null;
	};

	const onMouseMove = (e: MouseEvent<HTMLElement>) => {
		const card = e.currentTarget;
		const area = titleHoverArea(card, e.target);
		if (!area || e.buttons || keyboard.isDragging || keyboard.isResizing || hover.current?.area === area) {
			return;
		};

		const title = card.querySelector<HTMLElement>(selector);
		const text = title ? clippedTitleText(title) : '';
		hover.current = { area, shown: !!text };
		if (text) {
			Preview.tooltipShow({ text: U.String.htmlSpecialChars(text), element: title, className: 'cardTitle' });
		};
	};

	const onMouseOut = (e: MouseEvent<HTMLElement>) => {
		// Cancel our tooltip before the next property or control schedules its own.
		if (hover.current && titleHoverArea(e.currentTarget, e.relatedTarget) !== hover.current.area) {
			clear();
		};
	};

	useEffect(() => clear, []);

	return { onMouseMove, onMouseOut, clear };
};
