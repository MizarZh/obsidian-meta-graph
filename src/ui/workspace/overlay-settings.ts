import type {
	OverlayLayout,
	OverlayPanelId,
	OverlayPosition,
	SidePanelId,
} from '@/core/types/overlay';

export function setSidePanelVisible(
	layout: OverlayLayout,
	id: SidePanelId,
	visible: boolean,
): OverlayLayout {
	const hiddenPanels = layout.hiddenPanels.filter((panel) => panel !== id);
	if (!visible) hiddenPanels.push(id);
	const next = { ...layout, hiddenPanels };
	return visible ? activatePanel(next, id) : next;
}

export function moveOverlayPanel(
	layout: OverlayLayout,
	id: OverlayPanelId,
	position: OverlayPosition,
	visible: boolean,
): OverlayLayout {
	const activeTabs = { ...layout.activeTabs };
	const previous = layout.positions[id];
	if (activeTabs[previous] === id) delete activeTabs[previous];
	const next = {
		...layout,
		activeTabs,
		positions: { ...layout.positions, [id]: position },
	};
	return visible && id !== 'timeline' ? activatePanel(next, id) : next;
}

function activatePanel(
	layout: OverlayLayout,
	id: OverlayPanelId,
): OverlayLayout {
	return {
		...layout,
		activeTabs: { ...layout.activeTabs, [layout.positions[id]]: id },
	};
}
