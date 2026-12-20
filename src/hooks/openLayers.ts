/**
 * CIV-6113: what is open over the page, in the order it opened, so a key acts on the last opened only: Escape in a dialog
 * opened from a panel closes the dialog, not both, and Tab stays in that dialog. Escape and Tab keep their own lists, since a
 * menu closes with Escape but doesn't hold Tab.
 */
const layers = { escape: [] as symbol[], focus: [] as symbol[] };

export function pushLayer(key: keyof typeof layers): { isTop: () => boolean; remove: () => void } {
  const id = Symbol(key);
  layers[key].push(id);
  return {
    isTop: () => layers[key].at(-1) === id,
    remove: () => { layers[key] = layers[key].filter(l => l !== id); },
  };
}
