// Use pointer capture for cells on canvases that suppress mouse events.
// The ordinary dataview path retains its existing window mousedown listener.
export function bindCellOutsideDismiss (
	targetWindow: EventTarget,
	cellSelector: string,
	onDismiss: (event: MouseEvent) => void,
	pointerDown = false,
) {
	const eventName = pointerDown ? 'pointerdown' : 'mousedown';
	const cleanup = () => targetWindow.removeEventListener(eventName, handler, pointerDown);
	const handler = (event: MouseEvent) => {
		const target = event.target as Element;
		if (!target?.closest || target.closest(cellSelector) || target.closest('.menus')) return;
		cleanup();
		onDismiss(event);
	};
	targetWindow.addEventListener(eventName, handler, pointerDown);
	return cleanup;
};
