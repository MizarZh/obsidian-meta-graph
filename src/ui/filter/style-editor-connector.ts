interface Rect {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** Connect the visible card edge to the editor header without crossing controls. */
export function styleEditorConnector(card: Rect, editor: Rect) {
	const right = editor.left >= card.right;
	if (!right && editor.right > card.left) return undefined;
	const fromX = right ? card.right : card.left;
	const toX = right ? editor.left : editor.right;
	const fromY = (card.top + card.bottom) / 2;
	const toY = Math.min(editor.top + 32, (editor.top + editor.bottom) / 2);
	const middleX = (fromX + toX) / 2;
	const arrowX = toX + (right ? -6 : 6);
	return {
		path: `M ${fromX} ${fromY} H ${middleX} V ${toY} H ${toX}`,
		arrow: `${toX},${toY} ${arrowX},${toY - 4} ${arrowX},${toY + 4}`,
	};
}
