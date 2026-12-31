// Dragging from the library onto the timeline or the 3D view. A drag's payload
// can't be read until it is dropped, so what's being dragged is kept here too:
// the timeline can then show where, and as what, it will land.

export const DND_TYPE = 'application/x-lightshow';

export const dragged = { item: null }; // { kind: 'pattern' | 'look' | 'effect', key } while a drag is on

export function startDrag(e, item) {
  dragged.item = item;
  e.dataTransfer.setData(DND_TYPE, JSON.stringify(item));
  e.dataTransfer.effectAllowed = 'copy';
}
export function endDrag() { dragged.item = null; }

/** What was dropped (null when it's something else). */
export function readDrop(e) {
  if (!e.dataTransfer?.types.includes(DND_TYPE)) return null;
  try { return JSON.parse(e.dataTransfer.getData(DND_TYPE)); } catch { return null; }
}
