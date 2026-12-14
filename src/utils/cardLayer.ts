/**
 * CIV-3807 (#2107, Ryan: "It wont let me lcick on "this route""): a card's floating parts (the Report a problem form) are drawn
 * in a portal outside the card, so a "click outside closes the card" handler saw a click in the form as a click outside, closed
 * the card, and took the form with it. Whatever a card floats above the page carries this attribute, and every
 * outside-click handler treats a click inside it as a click inside the card.
 */
export const CARD_LAYER_ATTR = 'data-card-layer';

/** True when the event target is inside a card's floating part (a portal marked with CARD_LAYER_ATTR). */
export function isInCardLayer(target: EventTarget | null): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && target.closest(`[${CARD_LAYER_ATTR}]`) != null;
}

/**
 * CIV-5553 (#1723, Ryan: the About panel's × "reopens" it): the button that opens and closes a panel is outside the panel, so
 * a press on it while the panel was open counted as a click outside and closed the panel, then the button's own click
 * toggled it open again. Where the × sits just under that button, a press meant for the × landed on it. A panel's toggle
 * button carries this attribute with the panel's name, and that panel's outside-click handler leaves it to the button.
 */
export const PANEL_TOGGLE_ATTR = 'data-panel-toggle';

/** The About panel's name for PANEL_TOGGLE_ATTR (the header's (i) button). */
export const ABOUT_PANEL_TOGGLE = 'about';

/** True when the event target is inside the toggle button of the named panel (marked with PANEL_TOGGLE_ATTR). */
export function isPanelToggle(target: EventTarget | null, panel: string): boolean {
  return typeof Element !== 'undefined' && target instanceof Element && target.closest(`[${PANEL_TOGGLE_ATTR}="${panel}"]`) != null;
}
